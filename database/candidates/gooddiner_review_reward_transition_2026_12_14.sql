-- CANDIDATE ONLY. Not an approved migration; test on isolated PostgreSQL clone.
-- Do not apply before legal approval, exact frontend candidate + rollback rehearsal.
-- Preserves existing unlocked cards, reviews, visits and all user rows.
begin;
set local lock_timeout='3s';
lock table public.vouchers,gd_private.bookings,public.reviews,public.visits,gd_private.business_features,gd_private.venue_reviews in share row exclusive mode;
do $guard$
begin
 if exists(select 1 from public.vouchers) or exists(select 1 from gd_private.bookings where voucher_id is not null and status in ('pending','confirmed')) then
  raise exception 'LEGACY_VOUCHERS_REQUIRE_TRANSITION';
 end if;
 -- Never silently migrate a legacy review still awaiting publication. Also reject
 -- recent one-sided histories: the other party may already have seen the old vote.
 -- Resolve these cohorts without deleting or retracting published reviews.
 if exists(select 1 from public.reviews where status='pending')
 or exists(select 1 from gd_private.venue_reviews where removed_at is null and publish_at>now()) then
  raise exception 'LEGACY_PENDING_REVIEWS_REQUIRE_TRANSITION';
 end if;
 if exists(
  select 1 from public.visits v
  where v.status='confirmed' and v.checked_in_at>=now()-interval '31 days'
   and ((exists(select 1 from public.reviews r where r.visit_id=v.id))
     <> (exists(select 1 from gd_private.venue_reviews r where r.visit_id=v.id)))
 ) then raise exception 'LEGACY_ONE_SIDED_REVIEW_REQUIRE_TRANSITION';end if;
 if not exists(select 1 from gd_private.business_features where singleton and personal_reviews_enabled) then raise exception 'PERSONAL_REVIEW_GATE_CHANGED';end if;
 if coalesce(md5(pg_get_functiondef(to_regprocedure('gd_private.award_dinerpass_on_review()'))),'') <> '90ad5cd145cedc6276706ec3b6626fba' then raise exception 'SCHEMA_DRIFT_award_dinerpass_on_review';end if;
 if coalesce(md5(pg_get_functiondef(to_regprocedure('gd_private.dinerpass_progress(uuid)'))),'') <> 'f61fb414c5c7408f3c315057c61917b6' then raise exception 'SCHEMA_DRIFT_dinerpass_progress';end if;
 if coalesce(md5(pg_get_functiondef(to_regprocedure('gd_private.reward_reconcile()'))),'') <> '06fc52f78db7671e76c6730df1eebe88' then raise exception 'SCHEMA_DRIFT_reward_reconcile';end if;
 if coalesce(md5(pg_get_functiondef(to_regprocedure('public.gooddiner_venue_reviews(text,jsonb)'))),'') <> '35e757a45211037c9e0e238c016ed91f' then raise exception 'SCHEMA_DRIFT_gooddiner_venue_reviews';end if;
 if coalesce(md5(pg_get_functiondef(to_regprocedure('gd_private.process_review_lifecycle(integer)'))),'') <> 'b19959828d482558b717924c3abd89c9' then raise exception 'SCHEMA_DRIFT_process_review_lifecycle';end if;
 if coalesce(md5(pg_get_functiondef(to_regprocedure('public.publish_guest_review(uuid,integer,text)'))),'') <> '887ab551f78e6de5fdc349a768eeeb3f' then raise exception 'SCHEMA_DRIFT_publish_guest_review';end if;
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
-- Consumer reviews: 30-day submission window and shared publication deadline.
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
  insert into gd_private.venue_reviews(visit_id,customer_id,restaurant_id,rating,comment,created_at,publish_at) values(v.id,uid,v.restaurant_id,rate,msg,stamp,greatest(stamp+interval '24 hours',v.checked_in_at+interval '31 days')) on conflict(visit_id) do nothing returning id into rid;
  if rid is null then raise exception 'VISITA_GIA_RECENSITA';end if;
  return jsonb_build_object('id',rid,'publish_at',greatest(stamp+interval '24 hours',v.checked_in_at+interval '31 days'),'status','pending');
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

-- Structured feedback cutover, new rows only. Legacy reviews unchanged.
-- Both parties have 30 days from check-in. Neither review is released before
-- day 31 (common deadline plus 24h); no early-release shortcut in this candidate.
ALTER TABLE public.reviews ADD COLUMN courtesy_score integer, ADD COLUMN punctuality_score integer, ADD COLUMN behavior_score integer, ADD COLUMN blind_until timestamptz;
ALTER TABLE public.reviews ADD CONSTRAINT gd_review_criteria_consistent CHECK (
 (courtesy_score IS NULL AND punctuality_score IS NULL AND behavior_score IS NULL AND blind_until IS NULL)
 OR (courtesy_score IS NOT NULL AND punctuality_score IS NOT NULL AND behavior_score IS NOT NULL AND blind_until IS NOT NULL
 AND courtesy_score BETWEEN 1 AND 10 AND punctuality_score BETWEEN 1 AND 10 AND behavior_score BETWEEN 1 AND 10
 AND rating=(courtesy_score+punctuality_score+behavior_score+1)/3));
CREATE FUNCTION public.publish_guest_review_criteria(p_visit_id uuid,p_courtesy integer,p_punctuality integer,p_behavior integer,p_comment text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE new_review uuid; stamp timestamptz;
BEGIN
 IF auth.uid() IS NULL OR p_courtesy IS NULL OR p_punctuality IS NULL OR p_behavior IS NULL
 OR p_courtesy NOT BETWEEN 1 AND 10 OR p_punctuality NOT BETWEEN 1 AND 10 OR p_behavior NOT BETWEEN 1 AND 10
 OR p_comment IS NULL OR p_comment NOT IN ('Interazione rispettosa','Arrivo puntuale','Ritardo nella visita','Regole del locale rispettate','Regole del locale non rispettate') THEN
  RAISE EXCEPTION 'RECENSIONE_NON_VALIDA';
 END IF;
 SELECT v.checked_in_at INTO stamp FROM public.visits v JOIN public.restaurants r ON r.id=v.restaurant_id
 WHERE v.id=p_visit_id AND v.status='confirmed' AND r.owner_id=auth.uid() AND r.verified_at IS NOT NULL AND r.suspended_at IS NULL
 AND v.checked_in_at>=now()-interval '30 days' AND v.checked_in_at<=now() FOR UPDATE OF v;
 IF NOT FOUND THEN RAISE EXCEPTION 'VISITA_NON_VALIDA';END IF;
 new_review:=public.publish_guest_review(p_visit_id,(p_courtesy+p_punctuality+p_behavior+1)/3,p_comment);
 UPDATE public.reviews SET courtesy_score=p_courtesy,punctuality_score=p_punctuality,behavior_score=p_behavior,blind_until=stamp+interval '31 days' WHERE id=new_review AND rater_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'RECENSIONE_NON_VALIDA';END IF;
 RETURN new_review;
END $function$;
REVOKE ALL ON FUNCTION public.publish_guest_review_criteria(uuid,integer,integer,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.publish_guest_review_criteria(uuid,integer,integer,integer,text) TO authenticated;
-- Required synchronized UI switch and cache invalidation; old clients must update.
REVOKE EXECUTE ON FUNCTION public.publish_guest_review(uuid,integer,text) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION gd_private.process_review_lifecycle(p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.reviews%rowtype; promoted integer:=0; discarded integer:=0; expired integer:=0; n integer;
begin
 if not pg_catalog.pg_try_advisory_xact_lock(712643921) then return jsonb_build_object('busy',true);end if;
 for r in select * from public.reviews where status='pending' and created_at<=now()-interval '24 hours' and (blind_until is null or blind_until<=now()) order by created_at,id limit least(greatest(p_limit,1),500) for update skip locked loop
  perform 1 from public.profiles where id=r.customer_id for update;
  if gd_private.review_eligible(r.customer_id,(select checked_in_at from public.visits where id=r.visit_id))
  and exists(select 1 from public.visits v join public.restaurants x on x.id=v.restaurant_id where v.id=r.visit_id and v.status='confirmed' and x.verified_at is not null and x.suspended_at is null)
  then
   update public.reviews set status='published',published_at=greatest(created_at+interval '24 hours',coalesce(blind_until,created_at+interval '24 hours')) where id=r.id;
   promoted:=promoted+1;
  else
   update public.reviews set status='removed' where id=r.id; discarded:=discarded+1;
  end if;
 end loop;
 for r in select * from public.reviews rv where coalesce(rv.published_at,rv.created_at+interval '24 hours')<=now()-interval '12 months' and rv.status<>'pending'
  and not exists(select 1 from gd_private.review_retention_holds h where h.review_id=rv.id and h.until_at>now())
  and not exists(select 1 from public.disputes d where d.review_id=rv.id and d.status='pending')
  -- Preserve evidence for open rights requests from either review participant.
  -- This is a temporary retention exception, not authorization for further sharing.
  and not exists(select 1 from public.privacy_requests p where p.requester_id in (rv.customer_id,rv.rater_id) and p.status in ('received','in_review'))
  order by rv.created_at,rv.id limit least(greatest(p_limit,1),500) for update skip locked loop
  perform 1 from public.profiles where id=r.customer_id for update;
  -- Recheck after acquiring the profile lock. A request accepted after this
  -- check still needs operational coordination with the retention worker.
  if exists(select 1 from public.privacy_requests p where p.requester_id in (r.customer_id,r.rater_id) and p.status in ('received','in_review'))
   or exists(select 1 from gd_private.review_retention_holds h where h.review_id=r.id and h.until_at>now())
   or exists(select 1 from public.disputes d where d.review_id=r.id and d.status='pending') then continue;end if;
  if r.status='published' then
   perform gd_private.sync_dinerpass_unlocks(r.customer_id);
   -- Do not create new review-linked reward carry; historical carry remains intact.
  end if;
  delete from public.disputes where review_id=r.id and status<>'pending';
  delete from public.reviews where id=r.id;
  expired:=expired+1;
 end loop;
 return jsonb_build_object('published',promoted,'discarded',discarded,'expired',expired);
end $function$;
-- No direct review writes granted; add only read access to fields if existing column grants require it.
GRANT SELECT(courtesy_score,punctuality_score,behavior_score) ON public.reviews TO authenticated;

commit;
