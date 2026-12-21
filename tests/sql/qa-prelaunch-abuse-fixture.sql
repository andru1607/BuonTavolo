-- Isolated PostgreSQL schema, no production data. Actual production function definitions follow.
do $$ begin if current_database()<>'gooddiner_abuse_qa' then raise exception 'QA_ONLY';end if;end $$;
create role anon nologin;
create role authenticated nologin;
create schema auth;
create schema gd_private;
grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.profiles(id uuid primary key,role text,nickname text,customer_code text,confirmed boolean);
create table public.restaurants(id uuid primary key,owner_id uuid,verified_at timestamptz,suspended_at timestamptz);
create function gd_private.current_user_email_confirmed() returns boolean language sql stable as $$select coalesce((select confirmed from public.profiles where id=auth.uid()),false)$$;
create function gd_private.assert_merchant_access(venue uuid,actor uuid) returns void language plpgsql as $$begin if not exists(select 1 from public.restaurants where id=venue and owner_id=actor and verified_at is not null and suspended_at is null) then raise exception 'MERCHANT_ACCESS';end if;end$$;
create table gd_private.visit_tokens(id uuid primary key default gen_random_uuid(),customer_id uuid not null,created_at timestamptz default now(),expires_at timestamptz default now()+interval '90 seconds',consumed_at timestamptz,consumed_by uuid);
create table public.visits(id uuid primary key default gen_random_uuid(),token_id uuid unique,customer_id uuid,restaurant_id uuid,scanned_by uuid,guest_nickname text,guest_code text,visited_on date,checked_in_at timestamptz default now(),status text default 'confirmed');
create unique index fixture_one_visit on public.visits(customer_id,restaurant_id,visited_on) where status='confirmed';
create table gd_private.visit_audit(visit_id uuid,actor_id uuid,action text);
create table gd_private.marketing_public_cards(restaurant_id uuid primary key,published boolean);
create table gd_private.venue_reviews(id uuid primary key default gen_random_uuid(),visit_id uuid unique,customer_id uuid,restaurant_id uuid,rating integer,comment text,created_at timestamptz,publish_at timestamptz,removed_at timestamptz,reply text,reply_at timestamptz);
create table gd_private.venue_review_reports(id uuid primary key default gen_random_uuid(),review_id uuid,reporter_id uuid,reason text,created_at timestamptz default clock_timestamp(),unique(review_id,reporter_id));
insert into public.profiles values(md5('customer-a')::uuid,'customer','Fixture A','GD-A',true),(md5('customer-b')::uuid,'customer','Fixture B','GD-B',true),(md5('merchant-a')::uuid,'customer','Fixture merchant','GD-M',true);
insert into public.restaurants values(md5('venue-a')::uuid,md5('merchant-a')::uuid,now(),null);
insert into gd_private.marketing_public_cards values(md5('venue-a')::uuid,true);
insert into gd_private.venue_reviews(id,restaurant_id,rating,comment,publish_at) select md5('review-'||i)::uuid,md5('venue-a')::uuid,9,'Synthetic review',now()-interval '1 day' from generate_series(1,8)i;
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
  if not found or token_row.consumed_at is not null or token_row.expires_at<=now() then
    raise exception 'QR_SCADUTO_O_UTILIZZATO';
  end if;
  select * into member_row from public.profiles p where p.id=token_row.customer_id
    and p.role='customer';
  if not found then raise exception 'PROFILO_CLIENTE_NON_VALIDO'; end if;
  date_local := (now() at time zone 'Europe/Rome')::date;
  if exists(select 1 from public.visits v where v.customer_id=member_row.id
    and v.restaurant_id=p_restaurant_id and v.visited_on=date_local and v.status='confirmed') then
    raise exception 'VISITA_GIA_REGISTRATA';
  end if;
  insert into public.visits(token_id,customer_id,restaurant_id,scanned_by,
    guest_nickname,guest_code,visited_on)
  values(token_row.id,member_row.id,p_restaurant_id,uid,
    member_row.nickname,member_row.customer_code,date_local)
  returning id into new_visit;
  update gd_private.visit_tokens set consumed_at=now(),consumed_by=p_restaurant_id
    where id=token_row.id;
  insert into gd_private.visit_audit(visit_id,actor_id,action)
    values(new_visit,uid,'checkin');
  return query select new_visit,member_row.nickname,member_row.customer_code;
end;
$function$;
revoke all on function public.checkin_guest(text,uuid) from public,anon;
grant execute on function public.checkin_guest(text,uuid) to authenticated;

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
   if (select count(*) from gd_private.venue_review_reports where reporter_id=uid and created_at>now()-interval '24 hours')>=5 then raise exception 'TROPPE_SEGNALAZIONI';end if;
   insert into gd_private.venue_review_reports(review_id,reporter_id,reason) values(item.id,uid,msg) on conflict(review_id,reporter_id) do nothing;
  end if;
  return jsonb_build_object('ok',true);
 else raise exception 'AZIONE_NON_VALIDA';end if;
end $function$;
revoke all on function public.gooddiner_venue_reviews(text,jsonb) from public,anon;
grant execute on function public.gooddiner_venue_reviews(text,jsonb) to authenticated;

CREATE OR REPLACE FUNCTION public.issue_guest_qr()
 RETURNS TABLE(qr_token text, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
  created gd_private.visit_tokens%rowtype;
begin
  if uid is null or not exists(select 1 from public.profiles p
    where p.id=uid and p.role='customer') then
    raise exception 'ACCESSO_CLIENTE_RICHIESTO';
  end if;
  -- Simple per-user throttling; production also needs network CAPTCHA/rate limits.
  if (select count(*) from gd_private.visit_tokens t
    where t.customer_id=uid and t.created_at>now()-interval '1 minute') >= 5 then
    raise exception 'TROPPE_RICHIESTE_QR';
  end if;
  insert into gd_private.visit_tokens(customer_id) values(uid) returning * into created;
  return query select ('GD1:'||created.id::text), created.expires_at;
end;
$function$;
revoke all on function public.issue_guest_qr() from public,anon;
grant execute on function public.issue_guest_qr() to authenticated;
