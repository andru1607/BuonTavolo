-- Disposable QA database only. Synthetic business locations, no real data.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() <> 'gooddiner_discovery_qa' THEN RAISE EXCEPTION 'QA database only'; END IF; END $$;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $$;
CREATE SCHEMA auth;
CREATE SCHEMA gd_private;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('gd.qa.uid',true),'')::uuid $$;
CREATE TABLE public.restaurants(id uuid PRIMARY KEY,name text NOT NULL,city text NOT NULL,verified_at timestamptz,suspended_at timestamptz);
CREATE TABLE gd_private.marketing_public_cards(restaurant_id uuid PRIMARY KEY,published boolean NOT NULL);
CREATE TABLE gd_private.reward_locations(restaurant_id uuid PRIMARY KEY,address text,latitude double precision,longitude double precision);
CREATE TABLE gd_private.booking_settings(restaurant_id uuid PRIMARY KEY,enabled boolean,online_paused boolean,capacity integer,service_windows jsonb);
CREATE TABLE gd_private.merchant_licenses(restaurant_id uuid PRIMARY KEY,status text,active_until timestamptz);
CREATE TABLE gd_private.marketing_founders(restaurant_id uuid PRIMARY KEY,founder_number integer);
CREATE FUNCTION gd_private.marketing_qualified(uuid) RETURNS integer LANGUAGE sql STABLE AS $$ SELECT 0 $$;
CREATE FUNCTION gd_private.marketing_level(integer) RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'Aderente'::text $$;
CREATE OR REPLACE FUNCTION public.marketing_directory(p_query text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null then raise exception 'LOGIN_RICHIESTO';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'city',x.city,'booking_available',exists(select 1 from gd_private.booking_settings s join gd_private.merchant_licenses l on l.restaurant_id=s.restaurant_id where s.restaurant_id=x.id and s.enabled and not s.online_paused and s.capacity>0 and jsonb_array_length(s.service_windows)>0 and l.status in ('trialing','active') and l.active_until>now()),'level',gd_private.marketing_level(gd_private.marketing_qualified(x.id)),'founder_number',(select founder_number from gd_private.marketing_founders where restaurant_id=x.id)) order by x.name,x.id) from (select r.id,r.name,r.city from public.restaurants r join gd_private.marketing_public_cards c on c.restaurant_id=r.id and c.published where r.verified_at is not null and r.suspended_at is null and (position(lower(left(coalesce(p_query,''),100)) in lower(r.name||' '||r.city))>0 or coalesce(p_query,'')='') order by r.name,r.id limit 100) x),'[]'::jsonb);
end $function$;
REVOKE ALL ON FUNCTION public.marketing_directory(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.marketing_directory(text) TO authenticated;
DO $$ BEGIN
 IF md5(pg_get_functiondef('public.marketing_directory(text)'::regprocedure)) <> '79964f9bd8257fe4b89ecd45e3c685bf' THEN RAISE EXCEPTION 'FIXTURE_FINGERPRINT_MISMATCH'; END IF;
END $$;
INSERT INTO public.restaurants SELECT md5('qa-venue-'||n)::uuid,'QA locale '||lpad(n::text,3,'0'),CASE WHEN n=1 THEN 'Garda' ELSE 'Verona' END,CASE WHEN n=4 THEN NULL ELSE now() END,CASE WHEN n=3 THEN now() END FROM generate_series(1,110) n;
INSERT INTO gd_private.marketing_public_cards SELECT id,name<>'QA locale 002' FROM public.restaurants;
INSERT INTO gd_private.reward_locations SELECT id,'INDIRIZZO_NON_ESPOSTO',CASE name WHEN 'QA locale 005' THEN 91 WHEN 'QA locale 006' THEN 0 WHEN 'QA locale 007' THEN 'NaN'::double precision WHEN 'QA locale 008' THEN 45.5 ELSE 45.5 END,CASE name WHEN 'QA locale 006' THEN 0 WHEN 'QA locale 008' THEN NULL ELSE 10.7 END FROM public.restaurants WHERE name<>'QA locale 009';
INSERT INTO gd_private.booking_settings SELECT id,true,false,30,'[{}]'::jsonb FROM public.restaurants WHERE name='QA locale 001';
INSERT INTO gd_private.merchant_licenses SELECT id,'active',now()+interval '1 day' FROM public.restaurants WHERE name='QA locale 001';
INSERT INTO gd_private.marketing_founders SELECT id,1 FROM public.restaurants WHERE name='QA locale 001';
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000001',false);
CREATE TABLE public.qa_directory_baseline AS SELECT public.marketing_directory('') AS payload, public.marketing_directory('Garda') AS searched;
