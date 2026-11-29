CREATE OR REPLACE FUNCTION gd_private.booking_action(p_action text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); venue uuid; bid uuid; vid uuid; start_at timestamptz; size integer; nm text; pct integer; v public.vouchers%rowtype; b gd_private.bookings%rowtype; settings gd_private.booking_settings%rowtype; active boolean; next_status text; mode text; page_size integer; page_scope text; before_at timestamptz; before_id uuid; agenda_day date; agenda_status text; agenda_query text;
begin
 if actor is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from public.profiles where id=actor) then raise exception 'BOOKING_LOGIN_REQUIRED'; end if;
 select personal_reviews_enabled and rewards_enabled into active from gd_private.business_features where singleton;
 if p_action in ('settings_get','settings_set','pause_set','room_set') then
  venue:=(p_payload->>'restaurant_id')::uuid;
  perform gd_private.assert_merchant_access(venue,actor);
  if p_action='settings_set' then
   size:=(p_payload->>'max_party')::integer;
   if size is null or size not between 1 and 30 or p_payload->>'enabled' is null then raise exception 'BOOKING_INVALID'; end if;
   insert into gd_private.booking_settings(restaurant_id,enabled,max_party) values(venue,(p_payload->>'enabled')::boolean,size)
   on conflict(restaurant_id) do update set enabled=excluded.enabled,max_party=excluded.max_party,updated_at=now();
  elsif p_action in ('pause_set','room_set') then
   if jsonb_typeof(p_payload->'enabled') is distinct from 'boolean' then raise exception 'BOOKING_INVALID';end if;
   perform 1 from public.restaurants where id=venue for update;
   insert into gd_private.booking_settings(restaurant_id) values(venue) on conflict do nothing;
   if p_action='pause_set' then update gd_private.booking_settings set online_paused=(p_payload->>'enabled')::boolean,updated_at=now() where restaurant_id=venue;
   else update gd_private.booking_settings set room_enabled=(p_payload->>'enabled')::boolean,auto_confirm=case when (p_payload->>'enabled')::boolean then auto_confirm else false end,updated_at=now() where restaurant_id=venue;end if;
  end if;
  return coalesce((select jsonb_build_object('enabled',enabled,'max_party',max_party,'online_paused',online_paused,'room_enabled',room_enabled) from gd_private.booking_settings where restaurant_id=venue),'{"enabled":false,"max_party":30,"online_paused":false,"room_enabled":false}'::jsonb);
 elsif p_action='catalog' then
  return (select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'city',r.city,'address',loc.address,'max_party',s.max_party,'percent',case when active and o.enabled then o.percent else null end) order by r.name),'[]'::jsonb)
   from public.restaurants r join gd_private.booking_settings s on s.restaurant_id=r.id join gd_private.merchant_licenses l on l.restaurant_id=r.id
   left join gd_private.reward_offers o on o.restaurant_id=r.id left join gd_private.reward_locations loc on loc.restaurant_id=r.id
   where s.enabled and not s.online_paused and s.capacity>0 and jsonb_array_length(s.service_windows)>0 and r.verified_at is not null and r.suspended_at is null and l.status in ('trialing','active') and l.active_until>now() and r.owner_id<>actor);
 elsif p_action='list' then
  mode:=p_payload->>'mode';
  if mode is null or mode not in ('customer','merchant') then raise exception 'BOOKING_INVALID'; end if;
  if mode='merchant' then
   venue:=(p_payload->>'restaurant_id')::uuid;
   if not exists(select 1 from public.restaurants where id=venue and owner_id=actor) then raise exception 'BOOKING_FORBIDDEN'; end if;
  end if;
  page_size:=coalesce((p_payload->>'page_size')::integer,300);page_scope:=coalesce(p_payload->>'scope','all');before_at:=(p_payload->>'before_at')::timestamptz;before_id:=(p_payload->>'before_id')::uuid;agenda_day:=(nullif(p_payload->>'day',''))::date;agenda_status:=coalesce(p_payload->>'status','all');agenda_query:=btrim(coalesce(p_payload->>'query',''));
  if page_size not between 1 and 300 or page_scope not in ('all','active','history') or (before_at is null)<>(before_id is null) or (mode='customer' and (agenda_day is not null or agenda_status<>'all' or agenda_query<>'')) or agenda_status not in ('all','pending','confirmed','completed','cancelled','rejected','expired','no_show') or char_length(agenda_query)>80 then raise exception 'BOOKING_INVALID';end if;
  update gd_private.bookings x set status='expired',updated_at=now() where x.status='pending' and x.starts_at<=now() and ((mode='customer' and x.customer_id=actor) or (mode='merchant' and x.restaurant_id=venue));
  return (select coalesce(jsonb_agg(to_jsonb(q) order by q.starts_at desc,q.id desc),'[]'::jsonb) from (
   select x.id,x.restaurant_id,r.name as restaurant_name,x.booking_name,x.starts_at,x.party,x.status,x.discount_percent,x.arrived_at,x.source,x.auto_attendance_at,x.no_show_without_notice,x.no_show_feedback_at,x.no_show_dispute_at,x.no_show_resolved,case when x.no_show_dispute_at is not null and x.no_show_resolved is null then true else false end as no_show_dispute_pending,case when x.no_show_feedback_at is null then null when x.no_show_resolved='remove' then 'removed' when x.no_show_dispute_at is not null and x.no_show_resolved is null then 'contested' when x.no_show_feedback_at>now() then 'pending' else 'published' end as no_show_feedback_status,
    case when x.voucher_id is null then null when x.status='completed' and vv.status='redeemed' then true
    else coalesce(active,false) and vv.status='available' and vv.reward_restaurant_id=x.restaurant_id and vv.discount_percent=x.discount_percent and gd_private.reward_positive_count(x.customer_id)>=vv.milestone end as discount_valid,
    case when mode='customer' then x.voucher_id else null end as voucher_id,x.created_at from gd_private.bookings x join public.restaurants r on r.id=x.restaurant_id left join public.vouchers vv on vv.id=x.voucher_id
   where ((mode='customer' and x.customer_id=actor) or (mode='merchant' and x.restaurant_id=venue)) and (p_payload->>'booking_id' is null or x.id=(p_payload->>'booking_id')::uuid)
   and (page_scope='all' or (page_scope='active' and x.status in ('pending','confirmed')) or (page_scope='history' and x.status not in ('pending','confirmed')))
   and (agenda_day is null or (x.starts_at>=agenda_day::timestamp at time zone 'Europe/Rome' and x.starts_at<(agenda_day+1)::timestamp at time zone 'Europe/Rome'))
   and (agenda_status='all' or x.status=agenda_status)
   and (agenda_query='' or strpos(lower(x.booking_name),lower(agenda_query))>0)
   and (before_at is null or (x.starts_at,x.id)<(before_at,before_id))
   order by case when p_payload->>'page_size' is null and page_scope='all' and x.status in ('pending','confirmed') and x.starts_at>now() then 0 else 1 end,case when p_payload->>'page_size' is null and page_scope='all' and x.status in ('pending','confirmed') and x.starts_at>now() then x.starts_at end asc,x.starts_at desc,x.id desc limit page_size) q);
 elsif p_action='create' then
  venue:=(p_payload->>'restaurant_id')::uuid; start_at:=(p_payload->>'starts_at')::timestamptz; size:=(p_payload->>'party')::integer; nm:=btrim(p_payload->>'name'); vid:=nullif(p_payload->>'voucher_id','')::uuid;
  if start_at is null or start_at<now()+interval '15 minutes' or start_at>now()+interval '90 days' or size is null or nm is null or char_length(nm) not between 2 and 80 then raise exception 'BOOKING_INVALID'; end if;
  perform 1 from public.profiles where id=actor for update;
  perform 1 from public.restaurants where id=venue for update;
  update gd_private.bookings set status='expired',updated_at=now() where customer_id=actor and status='pending' and starts_at<=now();
  select s.* into settings from gd_private.booking_settings s join public.restaurants r on r.id=s.restaurant_id join gd_private.merchant_licenses l on l.restaurant_id=r.id where s.restaurant_id=venue and s.enabled and not s.online_paused and r.verified_at is not null and r.suspended_at is null and l.status in ('trialing','active') and l.active_until>now() and r.owner_id<>actor;
  if not found or size not between 1 and settings.max_party then raise exception 'BOOKING_UNAVAILABLE'; end if;
  if (select count(*) from gd_private.bookings where customer_id=actor and status in ('pending','confirmed') and starts_at>now())>=10 then raise exception 'BOOKING_LIMIT'; end if;
  if vid is not null then
   if not coalesce(active,false) then raise exception 'PREMI_NON_ATTIVI'; end if;
   select * into v from public.vouchers where id=vid and customer_id=actor for update;
   if not found or gd_private.reward_positive_count(actor)<v.milestone or exists(select 1 from gd_private.bookings where voucher_id=vid and status in ('pending','confirmed')) then raise exception 'BOOKING_VOUCHER_UNAVAILABLE'; end if;
   if v.status='pending' then
    perform gd_private.reward_action('claim',jsonb_build_object('voucher_id',vid,'restaurant_id',venue,'percent',(p_payload->>'percent')::integer));
    select * into v from public.vouchers where id=vid;
   end if;
   if v.status<>'available' or v.reward_restaurant_id is distinct from venue or v.discount_percent is null or v.discount_percent is distinct from (p_payload->>'percent')::integer then raise exception 'BOOKING_VOUCHER_UNAVAILABLE'; end if;
   pct:=v.discount_percent;
  end if;
  insert into gd_private.bookings(restaurant_id,customer_id,booking_name,starts_at,party,voucher_id,discount_percent,no_show_consent_at) values(venue,actor,nm,start_at,size,vid,pct,case when p_payload->>'no_show_consent_version'='no-show-v1' and gd_private.review_eligible(actor) then clock_timestamp() else null end) returning id into bid;
  return (select jsonb_build_object('id',id,'status',status,'discount_percent',discount_percent) from gd_private.bookings where id=bid);
 elsif p_action in ('customer_modify_slots','customer_modify') then
  bid:=(p_payload->>'id')::uuid;
  select * into b from gd_private.bookings where id=bid and customer_id=actor and source='online';
  if not found then raise exception 'BOOKING_FORBIDDEN';end if;
  perform 1 from public.profiles where id=actor for update;
  perform 1 from public.restaurants where id=b.restaurant_id for update;
  select * into b from gd_private.bookings where id=bid and customer_id=actor and source='online' for update;
  if not found or b.status not in ('pending','confirmed') or b.starts_at<=now() or b.arrived_at is not null then raise exception 'BOOKING_INVALID_STATUS';end if;
  if exists(select 1 from public.visits x where x.customer_id=actor and x.restaurant_id=b.restaurant_id and x.status='confirmed' and x.visited_on=(b.starts_at at time zone 'Europe/Rome')::date) then raise exception 'ROOM_ALREADY_ARRIVED';end if;
  select s.* into settings from gd_private.booking_settings s join public.restaurants r on r.id=s.restaurant_id join gd_private.merchant_licenses l on l.restaurant_id=r.id where s.restaurant_id=b.restaurant_id and s.enabled and not s.online_paused and r.verified_at is not null and r.suspended_at is null and l.status in ('trialing','active') and l.active_until>now() for update of s;
  if not found then raise exception 'BOOKING_UNAVAILABLE';end if;
  size:=(p_payload->>'party')::integer;
  if size is null or size not between 1 and settings.max_party then raise exception 'BOOKING_INVALID';end if;
  if p_action='customer_modify_slots' then
   return (select coalesce(jsonb_agg(jsonb_build_object('starts_at',q.st,'label',to_char(q.st at time zone 'Europe/Rome','HH24:MI')) order by q.st),'[]'::jsonb) from (select st from generate_series(((p_payload->>'day')::date+time '00:00') at time zone 'Europe/Rome',(((p_payload->>'day')::date+1)+time '00:00') at time zone 'Europe/Rome'-interval '30 minutes',interval '30 minutes') st where st>=now()+interval '15 minutes' and st<=now()+interval '90 days' and gd_private.booking_remaining(b.restaurant_id,st,b.id)>=size) q);
  end if;
  start_at:=(p_payload->>'starts_at')::timestamptz;
  if start_at is null or start_at<now()+interval '15 minutes' or start_at>now()+interval '90 days' then raise exception 'BOOKING_INVALID';end if;
  if start_at=b.starts_at and size=b.party then return jsonb_build_object('id',b.id,'status',b.status);end if;
  if gd_private.booking_remaining(b.restaurant_id,start_at,b.id)<size then raise exception 'BOOKING_SLOT_FULL';end if;
  if b.voucher_id is not null and (not coalesce(active,false) or not exists(select 1 from public.vouchers vv where vv.id=b.voucher_id and vv.status='available' and vv.reward_restaurant_id=b.restaurant_id and vv.discount_percent=b.discount_percent and gd_private.reward_positive_count(actor)>=vv.milestone)) then raise exception 'BOOKING_VOUCHER_UNAVAILABLE';end if;
  next_status:=case when size<=8 then 'confirmed' else 'pending' end;
  delete from gd_private.room_assignments where booking_id=b.id;
  update gd_private.booking_reputation_grants set revoked_at=clock_timestamp() where booking_id=b.id and revoked_at is null;
  update gd_private.bookings set starts_at=start_at,party=size,status=next_status,updated_at=now() where id=b.id;
  insert into gd_private.booking_changes(booking_id,actor_id,old_starts_at,new_starts_at,old_party,new_party) values(b.id,actor,b.starts_at,start_at,b.party,size);
  return jsonb_build_object('id',b.id,'status',next_status);
 elsif p_action='redeem' then
  bid:=(p_payload->>'id')::uuid;
  select * into b from gd_private.bookings where id=bid;
  if not found or b.status<>'confirmed' or b.voucher_id is null then raise exception 'BOOKING_INVALID_STATUS'; end if;
  perform gd_private.assert_merchant_access(b.restaurant_id,actor);
  select * into v from public.vouchers where id=b.voucher_id and customer_id=b.customer_id;
  if not found or v.status<>'available' then raise exception 'BOOKING_VOUCHER_UNAVAILABLE'; end if;
  select x.id into vid from public.visits x where x.customer_id=b.customer_id and x.restaurant_id=b.restaurant_id and x.status='confirmed' and x.visited_on=(b.starts_at at time zone 'Europe/Rome')::date and x.visited_on=(now() at time zone 'Europe/Rome')::date for update;
  if not found then raise exception 'VISITA_NON_VALIDA'; end if;
  perform 1 from public.profiles where id=b.customer_id for update;
  select * into v from public.vouchers where id=b.voucher_id and customer_id=b.customer_id for update;
  if not found or v.status<>'available' then raise exception 'BOOKING_VOUCHER_UNAVAILABLE'; end if;
  select * into b from gd_private.bookings where id=bid for update;
  if b.status<>'confirmed' then raise exception 'BOOKING_INVALID_STATUS'; end if;
  return gd_private.reward_action('redeem',jsonb_build_object('restaurant_id',b.restaurant_id,'visit_id',vid,'code',v.voucher_code));
 elsif p_action in ('confirm','reject','cancel','complete','no_show') then
  bid:=(p_payload->>'id')::uuid;
  select * into b from gd_private.bookings where id=bid;
  if not found then raise exception 'BOOKING_FORBIDDEN'; end if;
  if p_action='cancel' then
   if b.customer_id is distinct from actor and not exists(select 1 from public.restaurants where id=b.restaurant_id and owner_id=actor) then raise exception 'BOOKING_FORBIDDEN'; end if;
  else
   if not exists(select 1 from public.restaurants where id=b.restaurant_id and owner_id=actor) then raise exception 'BOOKING_FORBIDDEN'; end if;
  end if;
  perform 1 from public.profiles where id=b.customer_id for update;
  select * into b from gd_private.bookings where id=bid for update;
  if p_action='confirm' then
   perform gd_private.assert_merchant_access(b.restaurant_id,actor);
   if b.status<>'pending' or b.starts_at<=now() then raise exception 'BOOKING_INVALID_STATUS'; end if;
   if b.voucher_id is not null and (not coalesce(active,false) or not exists(select 1 from public.vouchers vv where vv.id=b.voucher_id and vv.status='available' and vv.reward_restaurant_id=b.restaurant_id and vv.discount_percent=b.discount_percent and gd_private.reward_positive_count(b.customer_id)>=vv.milestone)) then raise exception 'BOOKING_VOUCHER_UNAVAILABLE'; end if;
   next_status:='confirmed';
  elsif p_action='reject' and b.status='pending' then next_status:='rejected';
  elsif p_action='cancel' and b.status in ('pending','confirmed') and (b.starts_at>now() or b.status='pending') then
   if b.arrived_at is not null or (b.customer_id=actor and exists(select 1 from public.visits x where x.customer_id=actor and x.restaurant_id=b.restaurant_id and x.status='confirmed' and x.visited_on=(b.starts_at at time zone 'Europe/Rome')::date)) then raise exception 'ROOM_ALREADY_ARRIVED';end if;
   delete from gd_private.room_assignments where booking_id=b.id;
   update gd_private.booking_reputation_grants set revoked_at=clock_timestamp() where booking_id=b.id and revoked_at is null;
   next_status:='cancelled';
  elsif p_action='no_show' and (b.status='confirmed' or (b.status='completed' and b.auto_attendance_at is not null and b.auto_attendance_at>now()-interval '24 hours')) and b.starts_at+interval '30 minutes'<=now() then
   perform gd_private.assert_merchant_access(b.restaurant_id,actor);
   if b.arrived_at is not null or (b.customer_id is not null and exists(select 1 from public.visits x where x.customer_id=b.customer_id and x.restaurant_id=b.restaurant_id and x.status='confirmed' and x.visited_on=(b.starts_at at time zone 'Europe/Rome')::date)) then raise exception 'ROOM_ALREADY_ARRIVED';end if;
   if jsonb_typeof(p_payload->'without_notice') is distinct from 'boolean' then raise exception 'NO_SHOW_REASON_REQUIRED';end if;
   next_status:='no_show';
  elsif p_action='complete' and b.status='confirmed' and b.starts_at<=now() and b.voucher_id is null then
   if b.customer_id is not null and not exists(select 1 from public.visits vv where vv.customer_id=b.customer_id and vv.restaurant_id=b.restaurant_id and vv.status='confirmed' and vv.visited_on=(b.starts_at at time zone 'Europe/Rome')::date) then raise exception 'VISITA_NON_VALIDA'; end if;
   if b.customer_id is null and b.arrived_at is null then raise exception 'VISITA_NON_VALIDA';end if;
   next_status:='completed';
  else raise exception 'BOOKING_INVALID_STATUS'; end if;
  update gd_private.bookings set status=next_status,updated_at=now(),
  no_show_without_notice=case when next_status='no_show' then (p_payload->>'without_notice')::boolean else no_show_without_notice end,
  no_show_feedback_at=case when next_status='no_show' and (p_payload->>'without_notice')::boolean and b.source='online' and b.customer_id is not null and b.no_show_consent_at is not null and gd_private.review_eligible(b.customer_id) and exists(select 1 from gd_private.review_eligibility e where e.customer_id=b.customer_id and e.review_consent_at<=b.no_show_consent_at and e.adult_verified_at<=b.no_show_consent_at) and coalesce((select personal_reviews_enabled from gd_private.business_features where singleton),false) then clock_timestamp()+interval '24 hours' else no_show_feedback_at end
  where id=bid;
  return (select jsonb_build_object('status',status,'no_show_feedback_at',no_show_feedback_at) from gd_private.bookings where id=bid);
 else raise exception 'BOOKING_INVALID'; end if;
end $function$
;
create index if not exists gd_booking_customer_cursor_idx on gd_private.bookings(customer_id,starts_at desc,id desc);
create index if not exists gd_booking_venue_cursor_idx on gd_private.bookings(restaurant_id,starts_at desc,id desc);
