-- Export only the caller's own records, never credentials, operator IDs, or device endpoints.
create function public.gooddiner_export_private(p_category text,p_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid(); rows jsonb;
begin
 if uid is null or not exists(select 1 from public.profiles where id=uid) then raise exception 'LOGIN_RICHIESTO';end if;
 if p_offset is null or p_offset<0 or p_offset>100500 then raise exception 'OFFSET_NON_VALIDO';end if;
 case p_category
 when 'bookings' then select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into rows from (select id,restaurant_id,booking_name,starts_at,party,status,discount_percent,created_at,updated_at,arrived_at,source from gd_private.bookings where customer_id=uid order by created_at,id limit 500 offset p_offset) q;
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
end $$;
revoke all on function public.gooddiner_export_private(text,integer) from public,anon,authenticated;
grant execute on function public.gooddiner_export_private(text,integer) to authenticated;
-- The queue is read-only: it never asserts a request has been fulfilled.
create function public.gooddiner_privacy_operator_queue() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=auth.uid()) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 return jsonb_build_object('pending',(select count(*) from public.privacy_requests where status in ('received','in_review')),'items',coalesce((select jsonb_agg(to_jsonb(q)) from (select r.id,r.request_kind,r.status,r.created_at,r.created_at+interval '1 month' as initial_due_at,r.created_at+interval '1 month'<=now() as due_or_overdue,r.details from public.privacy_requests r where r.status in ('received','in_review') order by r.created_at,r.id limit 100) q),'[]'::jsonb));
end $$;
revoke all on function public.gooddiner_privacy_operator_queue() from public,anon,authenticated;
grant execute on function public.gooddiner_privacy_operator_queue() to authenticated;
