-- Applied to GoodDiner only; aggregate online covers; no new personal data.
CREATE OR REPLACE FUNCTION gd_private.merchant_gooddiner_covers(p_restaurant_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();
begin
 if actor is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from public.restaurants r where r.id=p_restaurant_id and r.owner_id=actor and r.verified_at is not null and r.suspended_at is null) then raise exception 'BOOKING_FORBIDDEN'; end if;
 return (with eligible as (
 select b.party,b.starts_at,(b.auto_attendance_at is not null and b.arrived_at is null) as presumed
 from gd_private.bookings b where b.restaurant_id=p_restaurant_id and b.source='online' and b.customer_id is not null
 and b.starts_at<=now() and (b.status='completed' or (b.status='confirmed' and b.arrived_at is not null and b.arrived_at<=now()))
 )
 select jsonb_build_object('total',coalesce(sum(party),0),'month',coalesce(sum(party) filter(where starts_at>=date_trunc('month',now() at time zone 'Europe/Rome') at time zone 'Europe/Rome'),0),'presumed',coalesce(sum(party) filter(where presumed),0)) from eligible);
end $function$;

CREATE OR REPLACE FUNCTION public.get_my_gooddiner_covers(p_restaurant_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select gd_private.merchant_gooddiner_covers(p_restaurant_id) $function$;

revoke all on function gd_private.merchant_gooddiner_covers(uuid) from public,anon,authenticated;
grant execute on function gd_private.merchant_gooddiner_covers(uuid) to authenticated;
revoke all on function public.get_my_gooddiner_covers(uuid) from public,anon,authenticated;
grant execute on function public.get_my_gooddiner_covers(uuid) to authenticated;
