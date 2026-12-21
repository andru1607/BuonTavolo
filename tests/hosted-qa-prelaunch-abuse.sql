begin;
do $guard$ begin
if not exists(select 1 from pg_trigger where tgname='gd_qa_block_external_signup' and tgenabled='O') or exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid' or coalesce(encrypted_password,'')<>'') or exists(select 1 from auth.sessions) then raise exception 'QA_ONLY'; end if;
end $guard$;
-- Candidate only. No live execution until verified backup, QA and explicit release.
-- Preserve signatures, grants, existing data and all feature flags.

set local lock_timeout='5s';
set local statement_timeout='30s';
do $preflight$ begin
if md5(pg_get_functiondef('public.checkin_guest(text,uuid)'::regprocedure)) is distinct from 'a52f54b5e95328871696665dfd3f9118' then raise exception 'PRELAUNCH_FUNCTION_DRIFT: checkin_guest(text,uuid)';end if;
if md5(pg_get_functiondef('public.gooddiner_venue_reviews(text,jsonb)'::regprocedure)) is distinct from '35e757a45211037c9e0e238c016ed91f' then raise exception 'PRELAUNCH_FUNCTION_DRIFT: gooddiner_venue_reviews(text,jsonb)';end if;
if md5(pg_get_functiondef('public.issue_guest_qr()'::regprocedure)) is distinct from '014b683836257205ac805da1f527d355' then raise exception 'PRELAUNCH_FUNCTION_DRIFT: issue_guest_qr()';end if;
end $preflight$;
CREATE OR REPLACE FUNCTION public.checkin_guest(p_qr_token text, p_restaurant_id uuid)
 RETURNS TABLE(visit_id uuid, guest_nickname text, guest_code text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
  token_row gd_private.visit_tokens%rowtype;
  member_row public.profiles%rowtype;
  new_visit uuid;
  date_local date;
  checked_at timestamptz;
begin
  if uid is null then raise exception 'LOGIN_RICHIESTO'; end if;
  if not exists(select 1 from public.restaurants r where r.id=p_restaurant_id
    and r.owner_id=uid and r.verified_at is not null and r.suspended_at is null) then
    raise exception 'RISTORANTE_NON_VERIFICATO';
  end if;
  perform gd_private.assert_merchant_access(p_restaurant_id,uid);
  if p_qr_token is null or p_qr_token !~ '^GD1:[0-9a-fA-F-]{36}$' then
    raise exception 'QR_NON_VALIDO';
  end if;
  select * into token_row from gd_private.visit_tokens t
    where t.id=substring(p_qr_token from 5)::uuid for update;
  -- Check expiry only after acquiring the row lock; transaction start time is stale.
  checked_at := clock_timestamp();
  if token_row.id is null or token_row.consumed_at is not null or token_row.expires_at<=checked_at then
    raise exception 'QR_SCADUTO_O_UTILIZZATO';
  end if;
  select * into member_row from public.profiles p where p.id=token_row.customer_id
    and p.role='customer';
  if not found then raise exception 'PROFILO_CLIENTE_NON_VALIDO'; end if;
  date_local := (checked_at at time zone 'Europe/Rome')::date;
  if exists(select 1 from public.visits v where v.customer_id=member_row.id
    and v.restaurant_id=p_restaurant_id and v.visited_on=date_local and v.status='confirmed') then
    raise exception 'VISITA_GIA_REGISTRATA';
  end if;
  insert into public.visits(token_id,customer_id,restaurant_id,scanned_by,
    guest_nickname,guest_code,visited_on,checked_in_at)
  values(token_row.id,member_row.id,p_restaurant_id,uid,
    member_row.nickname,member_row.customer_code,date_local,checked_at)
  returning id into new_visit;
  update gd_private.visit_tokens set consumed_at=checked_at,consumed_by=p_restaurant_id
    where id=token_row.id;
  insert into gd_private.visit_audit(visit_id,actor_id,action)
    values(new_visit,uid,'checkin');
  return query select new_visit,member_row.nickname,member_row.customer_code;
end;
$function$;

CREATE OR REPLACE FUNCTION public.gooddiner_venue_reviews(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); v public.visits%rowtype; venue uuid; item gd_private.venue_reviews%rowtype; rid uuid; rate integer; msg text; stamp timestamptz:=clock_timestamp();
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from public.profiles where id=uid) then raise exception 'LOGIN_RICHIESTO';end if;
 if p_action='mine' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'visit_id',r.visit_id,'restaurant_id',r.restaurant_id,'rating',r.rating,'comment',r.comment,'publish_at',r.publish_at,'status',case when r.removed_at is not null then 'removed' when r.publish_at>now() then 'pending' else 'published' end) order by r.created_at desc) from gd_private.venue_reviews r where r.customer_id=uid),'[]'::jsonb);
 elsif p_action='submit' then
  select * into v from public.visits where id=(p_payload->>'visit_id')::uuid and customer_id=uid and status='confirmed' and checked_in_at>=now()-interval '12 months' for update;
  if not found or exists(select 1 from public.restaurants where owner_id=uid) or not exists(select 1 from public.restaurants where id=v.restaurant_id and verified_at is not null and suspended_at is null and owner_id<>uid) then raise exception 'VISITA_NON_VALIDA';end if;
  rate:=(p_payload->>'rating')::integer;msg:=btrim(coalesce(p_payload->>'comment',''));
  if rate is null or rate not between 1 and 10 or char_length(msg)>1200 then raise exception 'RECENSIONE_NON_VALIDA';end if;
  insert into gd_private.venue_reviews(visit_id,customer_id,restaurant_id,rating,comment,created_at,publish_at) values(v.id,uid,v.restaurant_id,rate,msg,stamp,stamp+interval '24 hours') on conflict(visit_id) do nothing returning id into rid;
  if rid is null then raise exception 'VISITA_GIA_RECENSITA';end if;
  return jsonb_build_object('id',rid,'publish_at',stamp+interval '24 hours','status','pending');
 elsif p_action in ('public','merchant') then
  venue:=(p_payload->>'restaurant_id')::uuid;
  if not exists(select 1 from public.restaurants x where x.id=venue and x.verified_at is not null and x.suspended_at is null and ((p_action='merchant' and x.owner_id=uid) or (p_action='public' and exists(select 1 from gd_private.marketing_public_cards c where c.restaurant_id=x.id and c.published)))) then raise exception 'LOCALE_NON_DISPONIBILE';end if;
  return jsonb_build_object('count',(select count(*) from gd_private.venue_reviews r where r.restaurant_id=venue and r.removed_at is null and r.publish_at<=now()),'average',(select round(avg(r.rating),1) from gd_private.venue_reviews r where r.restaurant_id=venue and r.removed_at is null and r.publish_at<=now()),
   'items',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'date',(r.publish_at at time zone 'Europe/Rome')::date,'reply',r.reply) order by r.publish_at desc) from (select * from gd_private.venue_reviews where restaurant_id=venue and removed_at is null and publish_at<=now() order by publish_at desc,id limit 100) r),'[]'::jsonb));
 elsif p_action in ('reply','report') then
  select * into item from gd_private.venue_reviews where id=(p_payload->>'review_id')::uuid and removed_at is null and publish_at<=now() for update;
  if not found then raise exception 'RECENSIONE_NON_DISPONIBILE';end if;
  if not exists(select 1 from public.restaurants x where x.id=item.restaurant_id and x.verified_at is not null and x.suspended_at is null and (x.owner_id=uid or (p_action='report' and exists(select 1 from gd_private.marketing_public_cards c where c.restaurant_id=x.id and c.published)))) then raise exception 'NON_AUTORIZZATO';end if;
  msg:=btrim(coalesce(p_payload->>'message',''));
  if p_action='reply' then
   if char_length(msg)>1200 then raise exception 'RISPOSTA_NON_VALIDA';end if;
   update gd_private.venue_reviews set reply=nullif(msg,''),reply_at=stamp where id=item.id;
  else
   if char_length(msg) not between 10 and 500 then raise exception 'SEGNALAZIONE_NON_VALIDA';end if;
   -- Review rows are locked first; serialize reports by reporter across distinct reviews.
   perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,9462));
   if (select count(*) from gd_private.venue_review_reports where reporter_id=uid and created_at>clock_timestamp()-interval '24 hours')>=5 then raise exception 'TROPPE_SEGNALAZIONI';end if;
   insert into gd_private.venue_review_reports(review_id,reporter_id,reason) values(item.id,uid,msg) on conflict(review_id,reporter_id) do nothing;
  end if;
  return jsonb_build_object('ok',true);
 else raise exception 'AZIONE_NON_VALIDA';end if;
end $function$;

CREATE OR REPLACE FUNCTION public.issue_guest_qr()
 RETURNS TABLE(qr_token text, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
  created gd_private.visit_tokens%rowtype;
  issued_at timestamptz;
begin
  if uid is null or not exists(select 1 from public.profiles p
    where p.id=uid and p.role='customer')
    or not gd_private.current_user_email_confirmed()
    or exists(select 1 from public.restaurants r where r.owner_id=uid) then
    raise exception 'ACCESSO_CLIENTE_RICHIESTO';
  end if;
  -- Serialize same-account issuance; count and expiry use wall-clock time after the lock.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,9461));
  issued_at := clock_timestamp();
  if (select count(*) from gd_private.visit_tokens t
    where t.customer_id=uid and t.created_at>issued_at-interval '1 minute') >= 5 then
    raise exception 'TROPPE_RICHIESTE_QR';
  end if;
  insert into gd_private.visit_tokens(customer_id,created_at,expires_at) values(uid,issued_at,issued_at+interval '90 seconds') returning * into created;
  return query select ('GD1:'||created.id::text), created.expires_at;
end;
$function$;

do $test$
declare i int; ca uuid:='2351b8eb-2e2b-4d0c-b5bd-0cf56a7ca8b1'; ma uuid:='0a2eb7d7-dc33-46cf-872c-625ee563a31e'; ra uuid:='5928c530-1548-4253-9f2c-9fb11b66713a'; code text; expiry timestamptz; visit uuid;
begin
 perform set_config('request.jwt.claim.sub',ca::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 for i in 1..5 loop
 select qr_token,expires_at into code,expiry from public.issue_guest_qr();
 if expiry<=clock_timestamp()+interval '85 seconds' then raise exception 'FAIL_QR_LIFETIME';end if;
 end loop;
 begin perform public.issue_guest_qr();raise exception 'FAIL_QR_LIMIT';exception when raise_exception then if sqlerrm<>'TROPPE_RICHIESTE_QR' then raise;end if;end;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',ma::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ma,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 begin perform public.issue_guest_qr();raise exception 'FAIL_MERCHANT_QR';exception when raise_exception then if sqlerrm<>'ACCESSO_CLIENTE_RICHIESTO' then raise;end if;end;
 select visit_id into visit from public.checkin_guest(code,ra);
 if visit is null then raise exception 'FAIL_CHECKIN';end if;
 begin perform public.checkin_guest(code,ra);raise exception 'FAIL_REPLAY';exception when raise_exception then if sqlerrm<>'QR_SCADUTO_O_UTILIZZATO' then raise;end if;end;
 execute 'reset role';
 if not exists(select 1 from public.visits v join gd_private.visit_tokens t on v.token_id=t.id where v.id=visit and v.checked_in_at=t.consumed_at and v.checked_in_at>t.created_at and v.checked_in_at<t.expires_at) then raise exception 'FAIL_WALL_CLOCK';end if;
 -- No persistent flag or account modification.
end $test$;
select 'PASS' as qr_limit,'PASS' as qr_expiry,'PASS' as merchant_qr_denied,'PASS' as checkin,'PASS' as replay,'PASS' as timestamps;
rollback;