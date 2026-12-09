-- QA ONLY: proposal for two central gates. Other 11 functions are NOT migrated.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() <> 'gooddiner_qa' THEN RAISE EXCEPTION 'QA database only'; END IF; END $$;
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
        and m.status in ('trialing','active')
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
    (m.status in ('trialing','active')
      and r.verified_at is not null and r.suspended_at is null)
  from public.restaurants r
  left join gd_private.merchant_licenses m on m.restaurant_id=r.id
  where r.id=p_restaurant_id;
end;
$function$;
