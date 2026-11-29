-- No-show is a booking outcome, never a visit or a visit review.
alter table gd_private.bookings add column no_show_consent_at timestamptz,
 add column no_show_without_notice boolean,
 add column no_show_feedback_at timestamptz,
 add column no_show_dispute_at timestamptz,
 add column no_show_dispute_reason text check(char_length(no_show_dispute_reason) between 10 and 500),
 add column no_show_resolved text check(no_show_resolved in ('keep','remove')),
 add column no_show_resolved_at timestamptz,
 add column no_show_resolution_note text check(char_length(no_show_resolution_note) between 10 and 500),
 add column no_show_operator uuid references auth.users(id);
alter table gd_private.bookings add constraint gd_no_show_feedback_integrity check(no_show_feedback_at is null or (status='no_show' and source='online' and customer_id is not null and no_show_consent_at is not null and no_show_without_notice is true));
CREATE OR REPLACE FUNCTION gd_private.booking_action(p_action text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); venue uuid; bid uuid; vid uuid; start_at timestamptz; size integer; nm text; pct integer; v public.vouchers%rowtype; b gd_private.bookings%rowtype; settings gd_private.booking_settings%rowtype; active boolean; next_status text; mode text;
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
  update gd_private.bookings x set status='expired',updated_at=now() where x.status='pending' and x.starts_at<=now() and ((mode='customer' and x.customer_id=actor) or (mode='merchant' and x.restaurant_id=venue));
  return (select coalesce(jsonb_agg(to_jsonb(q) order by q.starts_at desc),'[]'::jsonb) from (
   select x.id,x.restaurant_id,r.name as restaurant_name,x.booking_name,x.starts_at,x.party,x.status,x.discount_percent,x.arrived_at,x.source,x.no_show_without_notice,x.no_show_feedback_at,case when x.no_show_feedback_at is null then null when x.no_show_resolved='remove' then 'removed' when x.no_show_dispute_at is not null and x.no_show_resolved is null then 'contested' when x.no_show_feedback_at>now() then 'pending' else 'published' end as no_show_feedback_status,
    case when x.voucher_id is null then null when x.status='completed' and vv.status='redeemed' then true
    else coalesce(active,false) and vv.status='available' and vv.reward_restaurant_id=x.restaurant_id and vv.discount_percent=x.discount_percent and gd_private.reward_positive_count(x.customer_id)>=vv.milestone end as discount_valid,
    case when mode='customer' then x.voucher_id else null end as voucher_id,x.created_at from gd_private.bookings x join public.restaurants r on r.id=x.restaurant_id left join public.vouchers vv on vv.id=x.voucher_id
   where (mode='customer' and x.customer_id=actor) or (mode='merchant' and x.restaurant_id=venue) order by x.starts_at desc limit 300) q);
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
  elsif p_action='cancel' and b.status in ('pending','confirmed') and (b.starts_at>now() or b.status='pending') then next_status:='cancelled';
  elsif p_action='no_show' and b.status='confirmed' and b.starts_at+interval '30 minutes'<=now() then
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
CREATE OR REPLACE FUNCTION public.gooddiner_export_private(p_category text, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); rows jsonb;
begin
 if uid is null or not exists(select 1 from public.profiles where id=uid) then raise exception 'LOGIN_RICHIESTO';end if;
 if p_offset is null or p_offset<0 or p_offset>100500 then raise exception 'OFFSET_NON_VALIDO';end if;
 case p_category
 when 'bookings' then select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into rows from (select id,restaurant_id,booking_name,starts_at,party,status,discount_percent,created_at,updated_at,arrived_at,source,no_show_consent_at,no_show_without_notice,no_show_feedback_at,no_show_dispute_at,no_show_dispute_reason,no_show_resolved,no_show_resolved_at,no_show_resolution_note from gd_private.bookings where customer_id=uid order by created_at,id limit 500 offset p_offset) q;
 when 'venue_reviews' then select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into rows from (select id,visit_id,restaurant_id,rating,comment,created_at,publish_at,removed_at,reply,reply_at from gd_private.venue_reviews where customer_id=uid order by created_at,id limit 500 offset p_offset) q;
 when 'privacy_choices' then select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into rows from (select notice_version,event_kind,terms_ack,privacy_ack,sharing_requested,recorded_at from gd_private.privacy_choice_events where user_id=uid order by recorded_at,id limit 500 offset p_offset) q;
 when 'review_eligibility' then select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into rows from (select adult_verified_at,adult_method,review_consent_at,review_notice_version from gd_private.review_eligibility where customer_id=uid order by customer_id limit 500 offset p_offset) q;
 when 'review_consent_events' then select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into rows from (select event_kind,recorded_at,method_or_version from gd_private.review_eligibility_events where customer_id=uid order by recorded_at,id limit 500 offset p_offset) q;
 when 'qr_sharing_choices' then select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into rows from (select c.chosen_at,c.revoked_at,c.notice_version,t.consumed_at,t.consumed_by from gd_private.reputation_token_choices c join gd_private.visit_tokens t on t.id=c.token_id where t.customer_id=uid order by c.chosen_at,c.token_id limit 500 offset p_offset) q;
 when 'qr_accesses' then select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into rows from (select restaurant_id,accessed_at,review_count from gd_private.reputation_access_log where customer_id=uid order by accessed_at,visit_id limit 500 offset p_offset) q;
 when 'booking_sharing_choices' then select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into rows from (select booking_id,notice_version,granted_at,revoked_at from gd_private.booking_reputation_grants where customer_id=uid order by granted_at,booking_id limit 500 offset p_offset) q;
 when 'booking_accesses' then select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into rows from (select booking_id,restaurant_id,accessed_at,review_count from gd_private.booking_reputation_access where customer_id=uid order by accessed_at,id limit 500 offset p_offset) q;
 when 'support' then select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into rows from (select id,category,message,status,created_at,updated_at,reply from gd_private.support_requests where requester_id=uid order by created_at,id limit 500 offset p_offset) q;
 when 'dinerpass_unlocks' then select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into rows from (select code,unlocked_at from gd_private.dinerpass_unlocks where customer_id=uid order by unlocked_at,code limit 500 offset p_offset) q;
 when 'reward_carry' then select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into rows from (select expired_positive from gd_private.review_reward_carry where customer_id=uid order by customer_id limit 500 offset p_offset) q;
 when 'push_preferences' then select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into rows from (select enrolled_at,last_seen_at,last_test_at,last_sent_at from gd_private.push_devices where user_id=uid order by enrolled_at,id limit 500 offset p_offset) q;
 else raise exception 'CATEGORIA_NON_VALIDA';
 end case;
 return rows;
end $function$
;
create function public.gooddiner_no_show_feedback(p_action text,p_payload jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); bid uuid; note text; decision text; row_b gd_private.bookings%rowtype;
begin
 if uid is null or not gd_private.current_user_email_confirmed() then raise exception 'LOGIN_RICHIESTO';end if;
 if p_action='contest' then
  bid:=(p_payload->>'booking_id')::uuid;note:=btrim(coalesce(p_payload->>'reason',''));
  if char_length(note) not between 10 and 500 then raise exception 'MOTIVAZIONE_RICHIESTA';end if;
  select * into row_b from gd_private.bookings where id=bid and customer_id=uid and status='no_show' for update;
  if not found or row_b.no_show_dispute_at is not null or row_b.updated_at<=now()-interval '12 months' then raise exception 'CONTESTAZIONE_NON_VALIDA';end if;
  update gd_private.bookings set no_show_dispute_at=clock_timestamp(),no_show_dispute_reason=note where id=bid;
  return jsonb_build_object('ok',true);
 elsif p_action in ('operator_list','operator_resolve') then
  if not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
  if p_action='operator_resolve' then
   bid:=(p_payload->>'booking_id')::uuid;note:=btrim(coalesce(p_payload->>'note',''));decision:=p_payload->>'decision';
   if decision is null or decision not in ('keep','remove') or char_length(note) not between 10 and 500 then raise exception 'MOTIVAZIONE_RICHIESTA';end if;
   update gd_private.bookings set no_show_resolved=decision,no_show_resolution_note=note,no_show_resolved_at=clock_timestamp(),no_show_operator=uid where id=bid and status='no_show' and no_show_dispute_at is not null and no_show_resolved is null;
   if not found then raise exception 'CONTESTAZIONE_NON_VALIDA';end if;
  end if;
  return coalesce((select jsonb_agg(to_jsonb(q)) from (select b.id,r.name as restaurant,b.starts_at,b.no_show_without_notice,b.no_show_feedback_at,b.no_show_dispute_at,b.no_show_dispute_reason from gd_private.bookings b join public.restaurants r on r.id=b.restaurant_id where b.no_show_dispute_at is not null and b.no_show_resolved is null order by b.no_show_dispute_at limit 100) q),'[]'::jsonb);
 else raise exception 'AZIONE_NON_VALIDA';end if;
end $$;
revoke all on function public.gooddiner_no_show_feedback(text,jsonb) from public,anon,authenticated;
grant execute on function public.gooddiner_no_show_feedback(text,jsonb) to authenticated;
