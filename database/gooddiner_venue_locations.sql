-- Applied migrations: additional_venue_location, edit_owned_venue_location.
ALTER TABLE public.merchant_applications ADD COLUMN venue_address text, ADD COLUMN venue_latitude double precision, ADD COLUMN venue_longitude double precision;
ALTER TABLE public.merchant_applications ADD CONSTRAINT gd_application_location_valid CHECK ((venue_address IS NULL AND venue_latitude IS NULL AND venue_longitude IS NULL) OR (venue_address IS NOT NULL AND char_length(btrim(venue_address)) BETWEEN 5 AND 200 AND venue_latitude IS NOT NULL AND venue_latitude BETWEEN -85 AND 85 AND venue_longitude IS NOT NULL AND venue_longitude BETWEEN -180 AND 180));
GRANT SELECT(venue_address) ON public.merchant_applications TO authenticated;
CREATE OR REPLACE FUNCTION gd_private.copy_approved_venue_location()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if new.verified_at is not null then
 insert into gd_private.reward_locations(restaurant_id,address,latitude,longitude)
 select new.id,a.venue_address,a.venue_latitude,a.venue_longitude from public.merchant_applications a where a.id=new.application_id and a.applicant_id=new.owner_id and a.venue_address is not null
 on conflict(restaurant_id) do nothing;
 end if;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION gd_private.manage_owned_venue_location(p_kind text, p_id uuid, p_address text DEFAULT NULL::text, p_latitude double precision DEFAULT NULL::double precision, p_longitude double precision DEFAULT NULL::double precision)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); a public.merchant_applications%rowtype; r public.restaurants%rowtype; loc gd_private.reward_locations%rowtype;
begin
 if actor is null or not gd_private.current_user_email_confirmed() or p_id is null then raise exception 'MERCHANT_FORBIDDEN';end if;
 if p_address is not null and (char_length(btrim(p_address)) not between 5 and 200 or p_latitude is null or not (p_latitude between -85 and 85) or p_longitude is null or not (p_longitude between -180 and 180)) then raise exception 'POSIZIONE_NON_VALIDA';end if;
 if p_address is null and (p_latitude is not null or p_longitude is not null) then raise exception 'POSIZIONE_NON_VALIDA';end if;
 if p_kind='application' then
 select * into a from public.merchant_applications where id=p_id and applicant_id=actor and status='pending' for update;
 if not found then raise exception 'MERCHANT_FORBIDDEN';end if;
 if p_address is not null then
 update public.merchant_applications set venue_address=btrim(p_address),venue_latitude=p_latitude,venue_longitude=p_longitude where id=a.id returning * into a;
 end if;
 return jsonb_build_object('id',a.id,'kind',p_kind,'name',a.restaurant_name,'city',a.city,'address',a.venue_address,'latitude',a.venue_latitude,'longitude',a.venue_longitude);
 elsif p_kind='restaurant' then
 select * into r from public.restaurants where id=p_id and owner_id=actor and verified_at is not null and suspended_at is null for update;
 if not found then raise exception 'MERCHANT_FORBIDDEN';end if;
 if p_address is not null then
 insert into gd_private.reward_locations(restaurant_id,address,latitude,longitude) values(r.id,btrim(p_address),p_latitude,p_longitude) on conflict(restaurant_id) do update set address=excluded.address,latitude=excluded.latitude,longitude=excluded.longitude,updated_at=now();
 end if;
 select * into loc from gd_private.reward_locations where restaurant_id=r.id;
 return jsonb_build_object('id',r.id,'kind',p_kind,'name',r.name,'city',r.city,'address',loc.address,'latitude',loc.latitude,'longitude',loc.longitude);
 else raise exception 'AZIONE_NON_VALIDA';end if;
end $function$;

CREATE OR REPLACE FUNCTION gd_private.submit_additional_venue(p_name text, p_city text, p_address text, p_latitude double precision, p_longitude double precision)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); result_id uuid;
begin
 if actor is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from public.restaurants where owner_id=actor and verified_at is not null and suspended_at is null) then raise exception 'MERCHANT_FORBIDDEN'; end if;
 if p_name is null or char_length(btrim(p_name)) not between 3 and 100 or p_city is null or char_length(btrim(p_city)) not between 2 and 100 or p_address is null or char_length(btrim(p_address)) not between 5 and 200 or p_latitude is null or not (p_latitude between -85 and 85) or p_longitude is null or not (p_longitude between -180 and 180) then raise exception 'MERCHANT_DETAILS_INVALID';end if;
 perform 1 from public.profiles where id=actor for update;
 if not found then raise exception 'MERCHANT_FORBIDDEN';end if;
 if exists(select 1 from public.merchant_applications where applicant_id=actor and status='pending') then raise exception 'MERCHANT_APPLICATION_EXISTS';end if;
 insert into public.merchant_applications(applicant_id,restaurant_name,city,source,status,venue_address,venue_latitude,venue_longitude) values(actor,btrim(p_name),btrim(p_city),'manual','pending',btrim(p_address),p_latitude,p_longitude) returning id into result_id;
 return result_id;
end $function$;

CREATE OR REPLACE FUNCTION public.manage_owned_venue_location(p_kind text, p_id uuid, p_address text DEFAULT NULL::text, p_latitude double precision DEFAULT NULL::double precision, p_longitude double precision DEFAULT NULL::double precision)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select gd_private.manage_owned_venue_location(p_kind,p_id,p_address,p_latitude,p_longitude) $function$;

CREATE OR REPLACE FUNCTION public.submit_additional_venue(p_name text, p_city text, p_address text, p_latitude double precision, p_longitude double precision)
 RETURNS uuid
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select gd_private.submit_additional_venue(p_name,p_city,p_address,p_latitude,p_longitude) $function$;
REVOKE ALL ON FUNCTION gd_private.submit_additional_venue(text,text,text,double precision,double precision) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION gd_private.submit_additional_venue(text,text,text,double precision,double precision) TO authenticated;
REVOKE ALL ON FUNCTION gd_private.manage_owned_venue_location(text,uuid,text,double precision,double precision) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION gd_private.manage_owned_venue_location(text,uuid,text,double precision,double precision) TO authenticated;
REVOKE ALL ON FUNCTION public.submit_additional_venue(text,text,text,double precision,double precision) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.submit_additional_venue(text,text,text,double precision,double precision) TO authenticated;
REVOKE ALL ON FUNCTION public.manage_owned_venue_location(text,uuid,text,double precision,double precision) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manage_owned_venue_location(text,uuid,text,double precision,double precision) TO authenticated;
REVOKE ALL ON FUNCTION gd_private.copy_approved_venue_location() FROM public,anon,authenticated;
CREATE TRIGGER gd_copy_approved_venue_location AFTER INSERT ON public.restaurants FOR EACH ROW EXECUTE FUNCTION gd_private.copy_approved_venue_location();
