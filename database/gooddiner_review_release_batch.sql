-- Release batch: delayed personal reviews, reciprocal venue reviews, moderation, retention.
-- Existing published reviews keep their original publication date. No sharing gates changed.
alter table public.reviews add column published_at timestamptz;
update public.reviews set published_at=created_at where status='published';
alter table public.reviews alter column published_at set default now();
alter table public.reviews drop constraint reviews_status_check;
alter table public.reviews add constraint reviews_status_check check(status in ('pending','published','removed'));
alter table public.reviews add constraint gd_review_published_time check(status<>'published' or published_at is not null);
create index gd_reviews_due_idx on public.reviews(created_at) where status='pending';
create index gd_reviews_expiry_idx on public.reviews(published_at) where published_at is not null;
alter policy gd_reviews_participants on public.reviews using (
 (rater_id=(select auth.uid()) and (published_at is null or published_at>now()-interval '12 months') and created_at>now()-interval '13 months')
 or (customer_id=(select auth.uid()) and published_at is not null and published_at<=now() and published_at>now()-interval '12 months' and status<>'pending')
);
create table gd_private.review_reward_carry(customer_id uuid primary key references public.profiles(id) on delete cascade,expired_positive bigint not null default 0 check(expired_positive>=0));
alter table gd_private.review_reward_carry enable row level security;
revoke all on gd_private.review_reward_carry from public,anon,authenticated;
create table gd_private.review_retention_holds(review_id uuid primary key references public.reviews(id) on delete cascade, reason text not null check(char_length(btrim(reason)) between 10 and 500), until_at timestamptz not null, operator_id uuid not null references auth.users(id), created_at timestamptz not null default now());
alter table gd_private.review_retention_holds enable row level security;
revoke all on gd_private.review_retention_holds from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.publish_guest_review(p_visit_id uuid, p_rating integer, p_comment text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
  visit_row public.visits%rowtype;
  new_review uuid;

begin
  if not coalesce((select f.personal_reviews_enabled
      from gd_private.business_features f where f.singleton=true),false) then
    raise exception 'RECENSIONI_PERSONALI_NON_ATTIVE';
  end if;
  if uid is null or p_rating is null or p_rating not between 1 and 10
     or p_comment is null or char_length(btrim(p_comment)) not between 10 and 1200 then
    raise exception 'RECENSIONE_NON_VALIDA';
  end if;
  select * into visit_row from public.visits v where v.id=p_visit_id for update;
  if not found or visit_row.status<>'confirmed' or visit_row.checked_in_at<=now()-interval '12 months' then
    raise exception 'VISITA_NON_CONFERMATA';
  end if;
  if not exists(select 1 from public.restaurants r where r.id=visit_row.restaurant_id
     and r.owner_id=uid and r.verified_at is not null and r.suspended_at is null) then
    raise exception 'RISTORANTE_NON_AUTORIZZATO';
  end if;
  perform gd_private.assert_merchant_access(visit_row.restaurant_id,uid);
  perform 1 from public.profiles p where p.id=visit_row.customer_id for update;
  if exists(select 1 from public.reviews rv where rv.visit_id=visit_row.id) then
    raise exception 'VISITA_GIA_RECENSITA';
  end if;
  insert into public.reviews(visit_id,customer_id,restaurant_id,rater_id,rating,comment,status,published_at)
  values(visit_row.id,visit_row.customer_id,visit_row.restaurant_id,uid,p_rating,btrim(p_comment),'pending',null)
  returning id into new_review;
  return new_review;
end;
$function$;

CREATE OR REPLACE FUNCTION gd_private.dinerpass_progress(p_customer uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select count(distinct rv.restaurant_id)::integer from public.reviews rv
 join public.visits v on v.id=rv.visit_id and v.customer_id=rv.customer_id and v.restaurant_id=rv.restaurant_id
 join public.restaurants r on r.id=rv.restaurant_id
 where rv.customer_id=p_customer and rv.status='published' and rv.published_at>now()-interval '12 months' and v.status='confirmed'
 and r.verified_at is not null and rv.rater_id<>p_customer
 and not exists(select 1 from public.disputes d where d.review_id=rv.id and d.status in ('pending','accepted'))
$function$
;

CREATE OR REPLACE FUNCTION gd_private.reward_positive_count(p_customer uuid)
 RETURNS bigint
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select coalesce((select expired_positive from gd_private.review_reward_carry where customer_id=p_customer),0)+(select count(*) from public.reviews where customer_id=p_customer and rating>=8 and status='published')
$function$
;

-- Award only at publication, not submission. Existing unlocks are never deleted on expiry.
create or replace function gd_private.award_dinerpass_on_review() returns trigger language plpgsql security definer set search_path='' as $$
declare n bigint;
begin
 if new.status='published' and (tg_op='INSERT' or old.status is distinct from 'published') then
  perform gd_private.sync_dinerpass_unlocks(new.customer_id);
  if new.rating>=8 then
   n:=gd_private.reward_positive_count(new.customer_id);
   if n>0 and n%10=0 and coalesce((select rewards_enabled from gd_private.business_features where singleton),false) then
    insert into public.vouchers(customer_id,milestone,status) values(new.customer_id,n,'pending') on conflict(customer_id,milestone) do nothing;
   end if;
  end if;
 end if;
 return new;
end $$;
drop trigger gd_award_dinerpass_on_review on public.reviews;
create trigger gd_award_dinerpass_on_review after insert or update of status on public.reviews for each row execute function gd_private.award_dinerpass_on_review();
create function gd_private.process_review_lifecycle(p_limit integer default 200) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.reviews%rowtype; promoted integer:=0; discarded integer:=0; expired integer:=0; n integer;
begin
 if not pg_catalog.pg_try_advisory_xact_lock(712643921) then return jsonb_build_object('busy',true);end if;
 for r in select * from public.reviews where status='pending' and created_at<=now()-interval '24 hours' order by created_at,id limit least(greatest(p_limit,1),500) for update skip locked loop
  perform 1 from public.profiles where id=r.customer_id for update;
  if gd_private.review_eligible(r.customer_id,(select checked_in_at from public.visits where id=r.visit_id))
  and exists(select 1 from public.visits v join public.restaurants x on x.id=v.restaurant_id where v.id=r.visit_id and v.status='confirmed' and x.verified_at is not null and x.suspended_at is null)
  then
   update public.reviews set status='published',published_at=created_at+interval '24 hours' where id=r.id;
   promoted:=promoted+1;
  else
   update public.reviews set status='removed' where id=r.id; discarded:=discarded+1;
  end if;
 end loop;
 for r in select * from public.reviews rv where coalesce(rv.published_at,rv.created_at+interval '24 hours')<=now()-interval '12 months' and rv.status<>'pending'
  and not exists(select 1 from gd_private.review_retention_holds h where h.review_id=rv.id and h.until_at>now())
  and not exists(select 1 from public.disputes d where d.review_id=rv.id and d.status='pending')
  order by rv.created_at,rv.id limit least(greatest(p_limit,1),500) for update skip locked loop
  perform 1 from public.profiles where id=r.customer_id for update;
  if r.status='published' then
   perform gd_private.sync_dinerpass_unlocks(r.customer_id);
   if r.rating>=8 then insert into gd_private.review_reward_carry(customer_id,expired_positive) values(r.customer_id,1) on conflict(customer_id) do update set expired_positive=gd_private.review_reward_carry.expired_positive+1; end if;
  end if;
  delete from public.disputes where review_id=r.id and status<>'pending';
  delete from public.reviews where id=r.id;
  expired:=expired+1;
 end loop;
 return jsonb_build_object('published',promoted,'discarded',discarded,'expired',expired);
end $$;
revoke all on function gd_private.process_review_lifecycle(integer) from public,anon,authenticated;
-- Separate venue reviews: permanent until legitimate removal, anonymous public display.
create table gd_private.venue_reviews(
 id uuid primary key default gen_random_uuid(),visit_id uuid not null unique references public.visits(id),
 customer_id uuid not null references public.profiles(id),restaurant_id uuid not null references public.restaurants(id),
 rating integer not null check(rating between 1 and 10),comment text not null default '' check(char_length(comment)<=1200),
 created_at timestamptz not null default clock_timestamp(),publish_at timestamptz not null default clock_timestamp()+interval '24 hours',
 removed_at timestamptz,reply text check(char_length(reply)<=1200),reply_at timestamptz,
 check(publish_at>=created_at+interval '24 hours')
);
create index gd_venue_reviews_public_idx on gd_private.venue_reviews(restaurant_id,publish_at) where removed_at is null;
alter table gd_private.venue_reviews enable row level security;
revoke all on gd_private.venue_reviews from public,anon,authenticated;
create table gd_private.venue_review_reports(
 id uuid primary key default gen_random_uuid(),review_id uuid not null references gd_private.venue_reviews(id),reporter_id uuid not null references auth.users(id),
 reason text not null check(char_length(btrim(reason)) between 10 and 500),created_at timestamptz not null default clock_timestamp(),
 resolved_at timestamptz,resolution text check(resolution in ('keep','remove')),operator_id uuid references auth.users(id),decision_note text,
 unique(review_id,reporter_id)
);
alter table gd_private.venue_review_reports enable row level security;
revoke all on gd_private.venue_review_reports from public,anon,authenticated;
create function public.gooddiner_venue_reviews(p_action text,p_payload jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); v public.visits%rowtype; venue uuid; item gd_private.venue_reviews%rowtype; rid uuid; rate integer; msg text; stamp timestamptz:=clock_timestamp();
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from public.profiles where id=uid) then raise exception 'LOGIN_RICHIESTO';end if;
 if p_action='mine' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'visit_id',r.visit_id,'restaurant_id',r.restaurant_id,'rating',r.rating,'comment',r.comment,'publish_at',r.publish_at,'status',case when r.removed_at is not null then 'removed' when r.publish_at>now() then 'pending' else 'published' end) order by r.created_at desc) from gd_private.venue_reviews r where r.customer_id=uid),'[]'::jsonb);
 elsif p_action='submit' then
  select * into v from public.visits where id=(p_payload->>'visit_id')::uuid and customer_id=uid and status='confirmed' for update;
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
end $$;
revoke all on function public.gooddiner_venue_reviews(text,jsonb) from public,anon,authenticated;
grant execute on function public.gooddiner_venue_reviews(text,jsonb) to authenticated;
CREATE OR REPLACE FUNCTION public.void_guest_visit(p_visit_id uuid, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  uid uuid := auth.uid();
  row_visit public.visits%rowtype;
begin
  if uid is null or p_reason is null or char_length(btrim(p_reason)) not between 10 and 500 then
    raise exception 'RICHIESTA_NON_VALIDA';
  end if;
  select * into row_visit from public.visits v where v.id=p_visit_id for update;
  if not found or row_visit.status<>'confirmed' then raise exception 'VISITA_NON_ATTIVA'; end if;
  if not exists(select 1 from public.restaurants r where r.id=row_visit.restaurant_id
     and r.owner_id=uid and r.verified_at is not null and r.suspended_at is null) then
     raise exception 'NON_AUTORIZZATO';
  end if;
  if exists(select 1 from public.reviews rv where rv.visit_id=p_visit_id) or exists(select 1 from gd_private.venue_reviews rv where rv.visit_id=p_visit_id) then
     raise exception 'RECENSIONE_PRESENTE_RICHIEDE_MODERAZIONE';
  end if;
  update public.visits set status='voided',void_reason=btrim(p_reason),voided_at=now()
    where id=p_visit_id;
  insert into gd_private.visit_audit(visit_id,actor_id,action,reason)
    values(p_visit_id,uid,'void',btrim(p_reason));
  return true;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.read_shared_dinerpass_reviews(p_visit_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); v public.visits%rowtype; cutoff timestamptz; items jsonb; n integer;
begin
 if uid is null then raise exception 'ACCESSO_NON_AUTORIZZATO'; end if;
 select approved_at into cutoff from gd_private.reputation_release where singleton and enabled and approved_at<=now();
 if cutoff is null then return jsonb_build_object('available',false); end if;
 -- Caller must own the venue, have scanned the customer, have a current license,
 -- and hold a fresh, confirmed visit from an explicitly shared QR. No customer-ID lookup.
 select * into v from public.visits where id=p_visit_id and scanned_by=uid
 and status='confirmed' and checked_in_at>now()-interval '5 minutes' for update;
 if not found or v.customer_id=uid then raise exception 'ACCESSO_NON_AUTORIZZATO'; end if;
 perform gd_private.assert_merchant_access(v.restaurant_id,uid);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v.customer_id::text,9412));
 if not exists(select 1 from gd_private.reputation_token_choices c
 join gd_private.visit_tokens t on t.id=c.token_id
 where c.token_id=v.token_id and c.chosen_at>=cutoff and c.revoked_at is null
 and t.customer_id=v.customer_id and t.consumed_by=v.restaurant_id
 and t.consumed_at is not null and t.consumed_at<=t.expires_at)
 then return jsonb_build_object('available',false); end if;
 if exists(select 1 from gd_private.reputation_access_log a where a.visit_id=v.id) then raise exception 'CONSULTAZIONE_GIA_ESEGUITA'; end if;
 if (select count(*) from gd_private.reputation_access_log a where a.actor_id=uid and a.accessed_at>now()-interval '1 minute')>=10 then raise exception 'TROPPE_CONSULTAZIONI'; end if;
 -- Only newly collected reviews from an explicitly share-enabled source visit.
 -- No legacy private reviews, free text, identifiers, pending/accepted disputes,
 -- aggregate person score, other visit details, or ratings older than 12 months.
 select coalesce(jsonb_agg(jsonb_build_object('restaurant',q.name,'rating',q.rating,'date',q.day) order by q.created_at desc),'[]'::jsonb)
 into items from (
 select r.name,rv.rating,(rv.published_at at time zone 'Europe/Rome')::date as day,rv.created_at
 from public.reviews rv join public.visits source on source.id=rv.visit_id and source.status='confirmed'
 join gd_private.reputation_token_choices c on c.token_id=source.token_id
 join public.restaurants r on r.id=rv.restaurant_id
 where rv.customer_id=v.customer_id and rv.status='published' and rv.published_at<=now() and gd_private.review_eligible(rv.customer_id)
 and rv.published_at>=greatest(cutoff,now()-interval '12 months') and c.chosen_at>=cutoff and c.revoked_at is null
 and not exists(select 1 from public.disputes d where d.review_id=rv.id and d.status in ('pending','accepted'))
 order by rv.created_at desc,rv.id limit 30
 ) q;
 n:=jsonb_array_length(items);
 insert into gd_private.reputation_access_log(visit_id,customer_id,restaurant_id,actor_id,review_count)
 values(v.id,v.customer_id,v.restaurant_id,uid,n);
 return jsonb_build_object('available',true,'reviews',items);
end $function$
;

CREATE OR REPLACE FUNCTION public.read_booking_reputation(p_booking_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); b gd_private.bookings%rowtype; g gd_private.booking_reputation_release%rowtype; items jsonb;
begin
 if uid is null or not gd_private.current_user_email_confirmed() then raise exception 'BOOKING_PROFILE_FORBIDDEN'; end if;
 select * into g from gd_private.booking_reputation_release where singleton and enabled and approved_at<=now();
 if not found then return jsonb_build_object('available',false,'reason','disabled'); end if;
 select x.* into b from gd_private.bookings x join public.restaurants r on r.id=x.restaurant_id
 where x.id=p_booking_id and r.owner_id=uid and x.source='online' and x.customer_id<>uid;
 if not found then raise exception 'BOOKING_PROFILE_FORBIDDEN'; end if;
 perform gd_private.assert_merchant_access(b.restaurant_id,uid);
 -- Serialize with customer withdrawal and other reads. Re-check after taking lock.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(b.customer_id::text,9412));
 select * into b from gd_private.bookings where id=p_booking_id and source='online' and status in ('pending','confirmed') and starts_at>now() for update;
 if not found or b.customer_id=uid then raise exception 'BOOKING_PROFILE_FORBIDDEN'; end if;
 perform gd_private.assert_merchant_access(b.restaurant_id,uid);
 select * into g from gd_private.booking_reputation_release where singleton and enabled and approved_at<=now() for share;
 if not found then return jsonb_build_object('available',false,'reason','disabled'); end if;
 if not exists(select 1 from gd_private.booking_reputation_grants a where a.booking_id=b.id and a.customer_id=b.customer_id and a.revoked_at is null and a.notice_version=g.notice_version and a.granted_at>=g.approved_at) then
  return jsonb_build_object('available',false,'reason','not_authorized');
 end if;
 -- Customer preference withdrawal (including the existing general privacy control) overrides grants.
 if exists(select 1 from gd_private.privacy_choice_events e where e.user_id=b.customer_id and e.event_kind='withdrawal' and e.recorded_at >= (select granted_at from gd_private.booking_reputation_grants where booking_id=b.id)) then
  return jsonb_build_object('available',false,'reason','not_authorized');
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,9413));
 if (select count(*) from gd_private.booking_reputation_access a where a.actor_id=uid and a.accessed_at>now()-interval '1 minute')>=10 then raise exception 'BOOKING_PROFILE_RATE_LIMIT'; end if;
 -- Reuse the explicit source-visit sharing evidence; no legacy private reviews,
 -- no free text, identifiers, aggregate score or pending/accepted disputes.
 select coalesce(jsonb_agg(jsonb_build_object('restaurant',q.name,'rating',q.rating,'date',q.day) order by q.created_at desc),'[]'::jsonb) into items
 from (select r.name,rv.rating,(rv.published_at at time zone 'Europe/Rome')::date as day,rv.created_at
 from public.reviews rv join public.visits v on v.id=rv.visit_id and v.status='confirmed' and v.customer_id=rv.customer_id and v.restaurant_id=rv.restaurant_id
 join gd_private.reputation_token_choices c on c.token_id=v.token_id and c.revoked_at is null
 join gd_private.visit_tokens t on t.id=c.token_id and t.customer_id=v.customer_id and t.consumed_by=v.restaurant_id and t.consumed_at is not null and t.consumed_at<=t.expires_at
 join gd_private.reputation_release qr on qr.singleton and qr.enabled and qr.approved_at<=now() and qr.approved_notice_version=c.notice_version and c.chosen_at>=qr.approved_at
 join public.restaurants r on r.id=rv.restaurant_id
 where rv.customer_id=b.customer_id and rv.status='published' and rv.published_at<=now() and gd_private.review_eligible(rv.customer_id)
 and rv.rater_id=v.scanned_by and r.verified_at is not null and r.suspended_at is null
 and rv.published_at>=greatest(g.approved_at,now()-interval '12 months') and c.chosen_at>=g.approved_at
 and c.chosen_at<=v.checked_in_at
 and not exists(select 1 from public.disputes d where d.review_id=rv.id and d.status in ('pending','accepted'))
 order by rv.created_at desc,rv.id limit 30) q;
 insert into gd_private.booking_reputation_access(booking_id,customer_id,restaurant_id,actor_id,review_count)
 values(b.id,b.customer_id,b.restaurant_id,uid,jsonb_array_length(items));
 return jsonb_build_object('available',true,'reviews',items);
end $function$
;

-- Human operator workflow; no self-verification or automatic punitive decisions.
create function public.gooddiner_review_moderation(p_action text,p_payload jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); target uuid; note text; decision text; report gd_private.venue_review_reports%rowtype; d public.disputes%rowtype; until_date timestamptz;
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if p_action='list' then return jsonb_build_object(
 'venue_reports',coalesce((select jsonb_agg(to_jsonb(q)) from (select a.id,a.reason,a.created_at,r.rating,r.comment,r.reply,r.restaurant_id from gd_private.venue_review_reports a join gd_private.venue_reviews r on r.id=a.review_id where a.resolved_at is null order by a.created_at limit 100) q),'[]'::jsonb),
 'guest_disputes',coalesce((select jsonb_agg(to_jsonb(q)) from (select a.id,a.reason,a.created_at,r.rating,r.comment,r.restaurant_id from public.disputes a join public.reviews r on r.id=a.review_id where a.status='pending' order by a.created_at limit 100) q),'[]'::jsonb));
 elsif p_action='age_lookup' then
  select p.id into target from public.profiles p where p.customer_code=btrim(p_payload->>'code') and p.id<>uid and not exists(select 1 from public.restaurants where owner_id=p.id);
  if target is null then raise exception 'CLIENTE_NON_VALIDO';end if;
  return jsonb_build_object('id',target,'adult_verified',exists(select 1 from gd_private.review_eligibility where customer_id=target and adult_verified_at is not null));
 elsif p_action='age_record' then
  perform public.record_review_adult_check((p_payload->>'customer_id')::uuid,(p_payload->>'verified')::boolean,p_payload->>'method');
  return jsonb_build_object('ok',true);
 end if;
 target:=(p_payload->>'id')::uuid;note:=btrim(coalesce(p_payload->>'note',''));decision:=p_payload->>'decision';
 if target is null or char_length(note) not between 10 and 500 then raise exception 'MOTIVAZIONE_RICHIESTA';end if;
 if p_action='venue_resolve' then
  if decision is null or decision not in ('keep','remove') then raise exception 'DECISIONE_NON_VALIDA';end if;
  select * into report from gd_private.venue_review_reports where id=target and resolved_at is null for update;
  if not found then raise exception 'SEGNALAZIONE_NON_DISPONIBILE';end if;
  if decision='remove' then update gd_private.venue_reviews set removed_at=clock_timestamp() where id=report.review_id;end if;
  update gd_private.venue_review_reports set resolved_at=clock_timestamp(),resolution=decision,operator_id=uid,decision_note=note where id=target;
 elsif p_action='guest_resolve' then
  if decision is null or decision not in ('keep','remove') then raise exception 'DECISIONE_NON_VALIDA';end if;
  select * into d from public.disputes where id=target and status='pending' for update;
  if not found then raise exception 'CONTESTAZIONE_NON_DISPONIBILE';end if;
  update public.disputes set status=case when decision='remove' then 'accepted' else 'rejected' end,resolved_at=now() where id=target;
  if decision='remove' then update public.reviews set status='removed' where id=d.review_id;end if;
  insert into gd_private.operator_audit(action_type,target_id,operator_label,decision_note) values(case when decision='remove' then 'dispute_accepted' else 'dispute_rejected' end,target,'operator:'||uid::text,note);
 elsif p_action='retention_hold' then
  until_date:=(p_payload->>'until_at')::timestamptz;if until_date is null or until_date<=now() or until_date>now()+interval '12 months' then raise exception 'SCADENZA_NON_VALIDA';end if;
  insert into gd_private.review_retention_holds(review_id,reason,until_at,operator_id) values(target,note,until_date,uid) on conflict(review_id) do update set reason=excluded.reason,until_at=excluded.until_at,operator_id=excluded.operator_id;
 else raise exception 'AZIONE_NON_VALIDA';end if;
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.gooddiner_review_moderation(text,jsonb) from public,anon,authenticated;
grant execute on function public.gooddiner_review_moderation(text,jsonb) to authenticated;
-- Use DB scheduler, not client clocks. Publication can be up to 5 minutes after 24h.
select cron.schedule('gooddiner-review-lifecycle','*/5 * * * *','select gd_private.process_review_lifecycle(200);');
