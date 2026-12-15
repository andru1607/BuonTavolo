-- QA ONLY. Minimal synthetic schema, no production data or secrets.
-- Adapted from PR #85; original definitions of the nine relevant functions refreshed from production metadata. Other dependencies are synthetic stubs. Not a full clone.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() <> 'gooddiner_qa' THEN RAISE EXCEPTION 'QA database only'; END IF; END $$;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE SCHEMA gd_private;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('gd.qa.uid',true),'')::uuid
$$;
GRANT USAGE ON SCHEMA auth TO authenticated,anon;
CREATE TABLE public.profiles(id uuid PRIMARY KEY);
CREATE TABLE public.restaurants(id uuid PRIMARY KEY,owner_id uuid NOT NULL,verified_at timestamptz,suspended_at timestamptz);
CREATE TABLE public.visits(id uuid PRIMARY KEY,restaurant_id uuid NOT NULL,customer_id uuid NOT NULL,status text NOT NULL,checked_in_at timestamptz NOT NULL);
CREATE TABLE public.reviews(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),visit_id uuid NOT NULL UNIQUE,customer_id uuid NOT NULL,restaurant_id uuid NOT NULL,rater_id uuid NOT NULL,rating integer NOT NULL CHECK(rating BETWEEN 1 AND 10),comment text NOT NULL,status text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),published_at timestamptz);
CREATE TABLE gd_private.merchant_licenses(restaurant_id uuid PRIMARY KEY,status text NOT NULL,active_until timestamptz NOT NULL);
CREATE TABLE gd_private.business_features(singleton boolean PRIMARY KEY,personal_reviews_enabled boolean);
CREATE TABLE gd_private.review_eligibility(customer_id uuid PRIMARY KEY,adult_verified_at timestamptz,review_consent_at timestamptz,review_notice_version text);
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY gd_reviews_participants ON public.reviews FOR SELECT TO authenticated USING (
 (rater_id=(SELECT auth.uid()) AND (published_at IS NULL OR published_at>now()-interval '1 year') AND created_at>now()-interval '1 year 1 mon')
 OR (customer_id=(SELECT auth.uid()) AND published_at IS NOT NULL AND published_at<=now() AND published_at>now()-interval '1 year' AND status<>'pending'));
GRANT SELECT ON public.reviews TO authenticated;
REVOKE ALL ON SCHEMA gd_private FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION gd_private.assert_merchant_access(p_restaurant_id uuid, p_owner_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_owner_id is null or p_restaurant_id is null
    or not exists (
      select 1 from public.restaurants r
      join gd_private.merchant_licenses m on m.restaurant_id=r.id
      where r.id=p_restaurant_id and r.owner_id=p_owner_id
        and r.verified_at is not null and r.suspended_at is null
        and m.status in ('trialing','active') and m.active_until>now()
    ) then
    raise exception 'ACCESSO_BUSINESS_NON_ATTIVO';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_merchant_license(p_restaurant_id uuid)
 RETURNS TABLE(license_status text, active_until timestamp with time zone, is_usable boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid := auth.uid();
begin
  if uid is null or p_restaurant_id is null
    or not exists(select 1 from public.restaurants r
      where r.id=p_restaurant_id and r.owner_id=uid) then
    raise exception 'RISTORANTE_NON_AUTORIZZATO';
  end if;
  return query
  select m.status, m.active_until,
    (m.status in ('trialing','active') and m.active_until>now()
      and r.verified_at is not null and r.suspended_at is null)
  from public.restaurants r
  left join gd_private.merchant_licenses m on m.restaurant_id=r.id
  where r.id=p_restaurant_id;
end;
$function$;

CREATE OR REPLACE FUNCTION gd_private.review_eligible(p_customer uuid, p_visit_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select exists(select 1 from gd_private.review_eligibility e
 where e.customer_id=p_customer and e.adult_verified_at is not null and e.review_consent_at is not null
 and e.review_notice_version='review-consent-v1'
 and (p_visit_at is null or (e.adult_verified_at<=p_visit_at and e.review_consent_at<=p_visit_at)))
$function$;

CREATE OR REPLACE FUNCTION gd_private.require_review_eligibility()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare visit_at timestamptz;
begin
 perform 1 from public.profiles where id=new.customer_id for update;
 select v.checked_in_at into visit_at from public.visits v where v.id=new.visit_id and v.customer_id=new.customer_id and v.restaurant_id=new.restaurant_id and v.status='confirmed';
 if visit_at is null or not gd_private.review_eligible(new.customer_id,visit_at) then raise exception 'RECENSIONE_NON_AUTORIZZATA_DAL_CLIENTE';end if;
 return new;
end $function$;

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

CREATE TRIGGER gd_require_review_eligibility BEFORE INSERT ON public.reviews FOR EACH ROW EXECUTE FUNCTION gd_private.require_review_eligibility();
REVOKE ALL ON FUNCTION public.publish_guest_review(uuid,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.publish_guest_review(uuid,integer,text) TO authenticated;
REVOKE ALL ON FUNCTION public.get_my_merchant_license(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_merchant_license(uuid) TO authenticated;
INSERT INTO public.profiles VALUES ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002'),('10000000-0000-4000-8000-000000000003');
INSERT INTO public.restaurants VALUES ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',now(),NULL);
INSERT INTO gd_private.merchant_licenses VALUES ('20000000-0000-4000-8000-000000000001','active',now()+interval '1 day');
INSERT INTO gd_private.business_features VALUES(true,true);
INSERT INTO gd_private.review_eligibility VALUES ('10000000-0000-4000-8000-000000000002',now()-interval '60 days',now()-interval '60 days','review-consent-v1');
INSERT INTO public.visits SELECT ('30000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002',CASE WHEN i=6 THEN 'cancelled' ELSE 'confirmed' END,now()-interval '1 day' FROM generate_series(1,12) i;
-- A historical one-sided review outside the new submission window is preserved.
UPDATE public.visits SET checked_in_at=now()-interval '40 days' WHERE id='30000000-0000-4000-8000-000000000012';
INSERT INTO public.reviews(visit_id,customer_id,restaurant_id,rater_id,rating,comment,status,published_at)
VALUES ('30000000-0000-4000-8000-000000000012','10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',9,'Recensione storica di prova','published',now()-interval '1 hour');

ALTER TABLE public.visits ADD COLUMN scanned_by uuid;
UPDATE public.visits SET scanned_by='10000000-0000-4000-8000-000000000001';
ALTER TABLE gd_private.business_features ADD COLUMN rewards_enabled boolean NOT NULL DEFAULT true;
CREATE TABLE public.vouchers(id uuid DEFAULT gen_random_uuid(),customer_id uuid,milestone bigint,status text, reward_restaurant_id uuid,discount_percent integer,claimed_at timestamptz,voucher_code text,UNIQUE(customer_id,milestone));
CREATE TABLE gd_private.bookings(voucher_id uuid,status text);
CREATE TABLE public.privacy_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_kind text,status text DEFAULT 'received',created_at timestamptz DEFAULT now(),details text,requester_id uuid,resolved_at timestamptz);
CREATE TABLE public.disputes(id uuid DEFAULT gen_random_uuid(),review_id uuid UNIQUE,customer_id uuid,status text);
CREATE TABLE gd_private.venue_reviews(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),visit_id uuid UNIQUE,customer_id uuid,restaurant_id uuid,rating integer,comment text,created_at timestamptz,publish_at timestamptz,removed_at timestamptz,reply text,reply_at timestamptz);
CREATE TABLE gd_private.venue_review_reports(id uuid DEFAULT gen_random_uuid(),review_id uuid,reporter_id uuid,reason text,created_at timestamptz DEFAULT now(),UNIQUE(review_id,reporter_id));
CREATE TABLE gd_private.marketing_public_cards(restaurant_id uuid,published boolean);
CREATE TABLE gd_private.review_retention_holds(review_id uuid,until_at timestamptz);
CREATE TABLE gd_private.review_reward_carry(customer_id uuid PRIMARY KEY,expired_positive bigint);
CREATE FUNCTION gd_private.current_user_email_confirmed() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() IS NOT NULL $$;
CREATE FUNCTION gd_private.sync_dinerpass_unlocks(uuid) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
CREATE FUNCTION gd_private.reward_positive_count(uuid) RETURNS bigint LANGUAGE sql AS $$ SELECT count(*) FROM public.reviews WHERE customer_id=$1 AND rating>=8 AND status='published' $$;
INSERT INTO gd_private.marketing_public_cards VALUES ('20000000-0000-4000-8000-000000000001',true);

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
$function$;

CREATE OR REPLACE FUNCTION gd_private.assert_merchant_access(p_restaurant_id uuid, p_owner_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_owner_id is null or p_restaurant_id is null
    or not exists (
      select 1 from public.restaurants r
      join gd_private.merchant_licenses m on m.restaurant_id=r.id
      where r.id=p_restaurant_id and r.owner_id=p_owner_id
        and r.verified_at is not null and r.suspended_at is null
        and m.status in ('trialing','active') and m.active_until>now()
    ) then
    raise exception 'ACCESSO_BUSINESS_NON_ATTIVO';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION gd_private.award_dinerpass_on_review()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION gd_private.process_review_lifecycle(p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION gd_private.require_review_eligibility()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare visit_at timestamptz;
begin
 perform 1 from public.profiles where id=new.customer_id for update;
 select v.checked_in_at into visit_at from public.visits v where v.id=new.visit_id and v.customer_id=new.customer_id and v.restaurant_id=new.restaurant_id and v.status='confirmed';
 if visit_at is null or not gd_private.review_eligible(new.customer_id,visit_at) then raise exception 'RECENSIONE_NON_AUTORIZZATA_DAL_CLIENTE';end if;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION gd_private.review_eligible(p_customer uuid, p_visit_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select exists(select 1 from gd_private.review_eligibility e
 where e.customer_id=p_customer and e.adult_verified_at is not null and e.review_consent_at is not null
 and e.review_notice_version='review-consent-v1'
 and (p_visit_at is null or (e.adult_verified_at<=p_visit_at and e.review_consent_at<=p_visit_at)))
$function$;

CREATE OR REPLACE FUNCTION gd_private.reward_reconcile()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=new.customer_id; n bigint;
begin
 perform 1 from public.profiles where id=uid for update;
 n:=gd_private.reward_positive_count(uid);
 update public.vouchers set status='suspended' where customer_id=uid and milestone>n and status in ('pending','available');
 update public.vouchers set status='pending',reward_restaurant_id=null,discount_percent=null,claimed_at=null,
 voucher_code='GD-'||upper(replace(gen_random_uuid()::text,'-',''))
 where customer_id=uid and milestone<=n and status='suspended';
 return new;
end $function$;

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
REVOKE ALL ON FUNCTION public.gooddiner_venue_reviews(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gooddiner_venue_reviews(text,jsonb) TO authenticated;
CREATE TRIGGER gd_test_award AFTER INSERT OR UPDATE OF status ON public.reviews FOR EACH ROW EXECUTE FUNCTION gd_private.award_dinerpass_on_review();
CREATE TRIGGER gd_test_reconcile AFTER UPDATE OF status ON public.reviews FOR EACH ROW EXECUTE FUNCTION gd_private.reward_reconcile();
