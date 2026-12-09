-- QA ONLY. Minimal synthetic schema, no production data or secrets.
-- Five function definitions from read-only snapshot 9/12. Omits rewards/notification/retention integrations.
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
INSERT INTO gd_private.review_eligibility VALUES ('10000000-0000-4000-8000-000000000002',now()-interval '10 days',now()-interval '10 days','review-consent-v1');
INSERT INTO public.visits SELECT ('30000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002',CASE WHEN i=6 THEN 'cancelled' ELSE 'confirmed' END,now()-interval '1 day' FROM generate_series(1,12) i;
INSERT INTO public.reviews(visit_id,customer_id,restaurant_id,rater_id,rating,comment,status,published_at)
VALUES ('30000000-0000-4000-8000-000000000012','10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',9,'Recensione storica di prova','published',now()-interval '1 hour');
