-- In-app activity center. Events are derived from authorized source records;
-- no duplicated review text, scores or other personal details.
create table gd_private.activity_notification_reads(
 user_id uuid not null references public.profiles(id) on delete cascade,
 event_key text not null check(char_length(event_key)<=160),
 read_at timestamptz not null default clock_timestamp(),
 primary key(user_id,event_key)
);
alter table gd_private.activity_notification_reads enable row level security;
revoke all on gd_private.activity_notification_reads from public,anon,authenticated;
create function gd_private.activity_notification_feed(p_uid uuid)
returns table(event_key text,kind text,event_at timestamptz) language sql stable security definer set search_path='' as $$
 with events as (
 select 'review:'||r.id::text as k,'guest_review'::text as t,r.published_at as a from public.reviews r where r.customer_id=p_uid and r.status='published' and r.published_at<=now()
 union all select 'visit:'||v.id::text,'visit_confirmed',v.checked_in_at from public.visits v where v.customer_id=p_uid and v.status='confirmed'
 union all select 'venue-written:'||r.id::text,'venue_review_published',r.publish_at from gd_private.venue_reviews r where r.customer_id=p_uid and r.removed_at is null and r.publish_at<=now()
 union all select 'venue-received:'||r.id::text,'venue_review_received',r.publish_at from gd_private.venue_reviews r join public.restaurants x on x.id=r.restaurant_id where x.owner_id=p_uid and x.verified_at is not null and x.suspended_at is null and r.removed_at is null and r.publish_at<=now()
 union all select 'venue-reply:'||r.id::text||':'||extract(epoch from r.reply_at)::text,'venue_reply',r.reply_at from gd_private.venue_reviews r where r.customer_id=p_uid and r.removed_at is null and r.publish_at<=now() and r.reply is not null
 union all select 'pass:'||u.code,'pass_unlocked',u.unlocked_at from gd_private.dinerpass_unlocks u join gd_private.dinerpass_catalog c on c.code=u.code where u.customer_id=p_uid and c.threshold>0
 union all select 'reward:'||v.id::text,'reward_earned',v.created_at from public.vouchers v where v.customer_id=p_uid and v.status in ('pending','available','redeemed')
 union all select 'dispute:'||d.id::text,'dispute_resolved',d.resolved_at from public.disputes d where d.customer_id=p_uid and d.status in ('accepted','rejected')
 union all select 'support:'||s.id::text||':'||extract(epoch from s.updated_at)::text,'support_reply',s.updated_at from gd_private.support_requests s where s.requester_id=p_uid and s.status='resolved' and s.reply is not null
 union all select 'merchant:'||a.id::text,'merchant_application',a.reviewed_at from public.merchant_applications a where a.applicant_id=p_uid and a.status in ('approved','rejected')
 union all select 'presence:'||r.id::text,'presence_request',r.requested_at from gd_private.marketing_requests r join public.restaurants x on x.id=r.restaurant_id where x.owner_id=p_uid and x.verified_at is not null and x.suspended_at is null and r.status='pending'
 union all select 'suspension:'||a.id::text,'merchant_status',a.recorded_at from gd_private.restaurant_suspension_audit a join public.restaurants x on x.id=a.restaurant_id where x.owner_id=p_uid
 union all select 'age:'||extract(epoch from e.adult_verified_at)::text,'age_verified',e.adult_verified_at from gd_private.review_eligibility e where e.customer_id=p_uid and e.adult_verified_at is not null
 )
 select k,t,a from events where a>=now()-interval '30 days' and a<=now() order by a desc,k limit 100
$$;
revoke all on function gd_private.activity_notification_feed(uuid) from public,anon,authenticated;
create function public.gooddiner_activity_notifications(p_action text default 'list',p_keys jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); n bigint; items jsonb;
begin
 if uid is null or not exists(select 1 from public.profiles where id=uid) then raise exception 'LOGIN_RICHIESTO';end if;
 if p_action='read' then
  if jsonb_typeof(p_keys) is distinct from 'array' or jsonb_array_length(p_keys)>100 then raise exception 'NOTIFICHE_NON_VALIDE';end if;
  insert into gd_private.activity_notification_reads(user_id,event_key)
  select uid,f.event_key from gd_private.activity_notification_feed(uid) f where f.event_key in (select jsonb_array_elements_text(p_keys))
  on conflict do nothing;
 elsif p_action<>'list' then raise exception 'AZIONE_NON_VALIDA';end if;
 select count(*) filter(where r.read_at is null),coalesce(jsonb_agg(jsonb_build_object('key',f.event_key,'kind',f.kind,'created_at',f.event_at,'read_at',r.read_at) order by f.event_at desc,f.event_key),'[]'::jsonb)
 into n,items from gd_private.activity_notification_feed(uid) f left join gd_private.activity_notification_reads r on r.user_id=uid and r.event_key=f.event_key;
 return jsonb_build_object('unread',n,'items',items);
end $$;
revoke all on function public.gooddiner_activity_notifications(text,jsonb) from public,anon,authenticated;
grant execute on function public.gooddiner_activity_notifications(text,jsonb) to authenticated;
-- Read receipts are bounded; no indefinite duplicate history.
select cron.schedule('gooddiner-notification-receipts-cleanup','17 3 * * *','delete from gd_private.activity_notification_reads where read_at<now()-interval ''31 days'';');
