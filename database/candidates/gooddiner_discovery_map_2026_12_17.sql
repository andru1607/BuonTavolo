-- CANDIDATE ONLY: do not apply on production or automatically.
-- Public business locations only. Before applying, verify the owner-facing publication notice
-- and confirm that stored locations are intended for public display, including non-bookable venues.
-- Keep the existing login, publication, suspension, verification and pagination gates.
begin;
set local lock_timeout='3s';
do $guard$
begin
 if coalesce(md5(pg_get_functiondef(to_regprocedure('public.marketing_directory(text)'))),'') <> '79964f9bd8257fe4b89ecd45e3c685bf' then raise exception 'SCHEMA_DRIFT_marketing_directory'; end if;
 if has_function_privilege('anon','public.marketing_directory(text)','EXECUTE') or not has_function_privilege('authenticated','public.marketing_directory(text)','EXECUTE') then raise exception 'DIRECTORY_ACL_DRIFT'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.marketing_directory(p_query text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null then raise exception 'LOGIN_RICHIESTO';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'city',x.city,'published',true,'latitude',x.latitude,'longitude',x.longitude,'booking_available',exists(select 1 from gd_private.booking_settings s join gd_private.merchant_licenses l on l.restaurant_id=s.restaurant_id where s.restaurant_id=x.id and s.enabled and not s.online_paused and s.capacity>0 and jsonb_array_length(s.service_windows)>0 and l.status in ('trialing','active') and l.active_until>now()),'level',gd_private.marketing_level(gd_private.marketing_qualified(x.id)),'founder_number',(select founder_number from gd_private.marketing_founders where restaurant_id=x.id)) order by x.name,x.id) from (select r.id,r.name,r.city,case when l.latitude between -85 and 85 and l.longitude between -180 and 180 and not (l.latitude=0 and l.longitude=0) then l.latitude end as latitude,case when l.latitude between -85 and 85 and l.longitude between -180 and 180 and not (l.latitude=0 and l.longitude=0) then l.longitude end as longitude from public.restaurants r join gd_private.marketing_public_cards c on c.restaurant_id=r.id and c.published left join gd_private.reward_locations l on l.restaurant_id=r.id where r.verified_at is not null and r.suspended_at is null and (position(lower(left(coalesce(p_query,''),100)) in lower(r.name||' '||r.city))>0 or coalesce(p_query,'')='') order by r.name,r.id limit 100) x),'[]'::jsonb);
end $function$;
do $guard$
begin
 if has_function_privilege('anon','public.marketing_directory(text)','EXECUTE') or not has_function_privilege('authenticated','public.marketing_directory(text)','EXECUTE') then raise exception 'DIRECTORY_ACL_CHANGED'; end if;
end $guard$;
commit;
