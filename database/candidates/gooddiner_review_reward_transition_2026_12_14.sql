-- CANDIDATE ONLY. Not an approved migration; test on isolated PostgreSQL clone.
-- Do not apply before legal approval, exact frontend candidate + rollback rehearsal.
-- Preserves existing unlocked cards, reviews, visits and all user rows.
begin;
set local lock_timeout='3s';
lock table public.vouchers,gd_private.bookings,public.reviews,public.visits,gd_private.business_features in share row exclusive mode;
do $guard$
begin
 if exists(select 1 from public.vouchers) or exists(select 1 from gd_private.bookings where voucher_id is not null and status in ('pending','confirmed')) then
  raise exception 'LEGACY_VOUCHERS_REQUIRE_TRANSITION';
 end if;
 if not exists(select 1 from gd_private.business_features where singleton and personal_reviews_enabled) then raise exception 'PERSONAL_REVIEW_GATE_CHANGED';end if;
 if coalesce(md5(pg_get_functiondef(to_regprocedure('gd_private.award_dinerpass_on_review()'))),'') <> '90ad5cd145cedc6276706ec3b6626fba' then raise exception 'SCHEMA_DRIFT_award_dinerpass_on_review';end if;
 if coalesce(md5(pg_get_functiondef(to_regprocedure('gd_private.dinerpass_progress(uuid)'))),'') <> 'f61fb414c5c7408f3c315057c61917b6' then raise exception 'SCHEMA_DRIFT_dinerpass_progress';end if;
 if coalesce(md5(pg_get_functiondef(to_regprocedure('gd_private.reward_reconcile()'))),'') <> '06fc52f78db7671e76c6730df1eebe88' then raise exception 'SCHEMA_DRIFT_reward_reconcile';end if;
 if coalesce(md5(pg_get_functiondef(to_regprocedure('public.gooddiner_venue_reviews(text,jsonb)'))),'') <> '35e757a45211037c9e0e238c016ed91f' then raise exception 'SCHEMA_DRIFT_gooddiner_venue_reviews';end if;
end $guard$;
-- Stop new review-linked vouchers and claims, without turning off reciprocal reviews.
update gd_private.business_features set rewards_enabled=false where singleton;
CREATE OR REPLACE FUNCTION gd_private.award_dinerpass_on_review()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 return new;
end $function$;
CREATE OR REPLACE FUNCTION gd_private.reward_reconcile()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 return new;
end $function$;
-- Collectibles use distinct verified venues visited in rolling 12 months; existing unlock rows remain.
CREATE OR REPLACE FUNCTION gd_private.dinerpass_progress(p_customer uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select count(distinct v.restaurant_id)::integer
 from public.visits v join public.restaurants r on r.id=v.restaurant_id
 where v.customer_id=p_customer and v.status='confirmed'
 and v.checked_in_at>now()-interval '12 months' and v.checked_in_at<=now()
 and r.verified_at is not null and r.suspended_at is null and r.owner_id<>p_customer
 and v.scanned_by<>p_customer
$function$;
-- Consumer reviews only: 30-day submission window. Guest review rules unchanged in this candidate.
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
  select * into v from public.visits where id=(p_payload->>'visit_id')::uuid and customer_id=uid and status='confirmed' and checked_in_at>=now()-interval '30 days' and checked_in_at<=now() for update;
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
commit;
