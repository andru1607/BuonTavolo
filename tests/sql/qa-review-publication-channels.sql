-- Synthetic QA only, run after the operator contract (existing fixtures provide all other tables).
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() <> 'gooddiner_qa' THEN RAISE EXCEPTION 'QA database only'; END IF; END $$;
ALTER TABLE public.vouchers ADD COLUMN created_at timestamptz DEFAULT now();
ALTER TABLE gd_private.restaurant_suspension_audit ADD COLUMN id uuid DEFAULT gen_random_uuid(),ADD COLUMN recorded_at timestamptz DEFAULT now();
CREATE TABLE gd_private.dinerpass_unlocks(customer_id uuid,code text,unlocked_at timestamptz);
CREATE TABLE gd_private.dinerpass_catalog(code text,threshold integer);
CREATE TABLE public.merchant_applications(id uuid,applicant_id uuid,status text,reviewed_at timestamptz);
CREATE TABLE gd_private.marketing_requests(id uuid,restaurant_id uuid,status text,requested_at timestamptz);
CREATE TABLE gd_private.activity_notification_reads(user_id uuid,event_key text,read_at timestamptz DEFAULT now(),UNIQUE(user_id,event_key));
CREATE TABLE gd_private.booking_notifications(id uuid,recipient_id uuid,created_at timestamptz,read_at timestamptz);
GRANT SELECT ON public.visits,public.restaurants,public.vouchers TO authenticated;
CREATE OR REPLACE FUNCTION gd_private.activity_notification_feed(p_uid uuid)
 RETURNS TABLE(event_key text, kind text, event_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION gd_private.push_due_events(p_uid uuid, p_enrolled timestamp with time zone)
 RETURNS TABLE(event_key text, event_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select k,a from (
 select f.event_key as k,f.event_at as a from gd_private.activity_notification_feed(p_uid) f where not exists(select 1 from gd_private.activity_notification_reads r where r.user_id=p_uid and r.event_key=f.event_key)
 union all select 'booking:'||n.id::text,n.created_at from gd_private.booking_notifications n where n.recipient_id=p_uid and n.read_at is null
 union all select 'reminder:'||b.id::text||':'||extract(epoch from b.starts_at)::text,b.starts_at-interval '2 hours' from gd_private.bookings b where b.status='confirmed' and b.starts_at>now() and b.starts_at<=now()+interval '2 hours' and (b.customer_id=p_uid or exists(select 1 from public.restaurants r where r.id=b.restaurant_id and r.owner_id=p_uid and r.suspended_at is null))
 ) q where a>=p_enrolled and a>=now()-interval '24 hours' and a<=now()
$function$;

CREATE OR REPLACE FUNCTION public.get_my_dinerpass_counts()
 RETURNS TABLE(confirmed_visits bigint, published_reviews bigint, positive_reviews bigint, pending_rewards bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select
    (select count(*) from public.visits v
      where v.customer_id=auth.uid() and v.status='confirmed')::bigint,
    (select count(*) from public.reviews r
      where r.customer_id=auth.uid() and r.status='published')::bigint,
    (select count(*) from public.reviews r
      where r.customer_id=auth.uid() and r.status='published' and r.rating>=8)::bigint,
    (select count(*) from public.vouchers v
      where v.customer_id=auth.uid() and v.status='pending')::bigint
  where auth.uid() is not null;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_restaurant_counts(p_restaurant_id uuid)
 RETURNS TABLE(confirmed_visits bigint, published_reviews bigint, todays_visits bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select
    (select count(*) from public.visits v
      where v.restaurant_id=r.id and v.status='confirmed')::bigint,
    (select count(*) from public.reviews rv
      where rv.restaurant_id=r.id and rv.status='published')::bigint,
    (select count(*) from public.visits v
      where v.restaurant_id=r.id and v.status='confirmed'
        and v.visited_on=(now() at time zone 'Europe/Rome')::date)::bigint
  from public.restaurants r
  where r.id=p_restaurant_id and r.owner_id=auth.uid()
    and r.verified_at is not null and r.suspended_at is null;
$function$;

CREATE OR REPLACE FUNCTION public.gooddiner_activity_notifications(p_action text DEFAULT 'list'::text, p_keys jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
REVOKE ALL ON FUNCTION gd_private.activity_notification_feed(uuid),gd_private.push_due_events(uuid,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.gooddiner_activity_notifications(text,jsonb),public.get_my_dinerpass_counts(),public.get_my_restaurant_counts(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gooddiner_activity_notifications(text,jsonb),public.get_my_dinerpass_counts(),public.get_my_restaurant_counts(uuid) TO authenticated;
-- Record target keys separately from older fixture events.
CREATE TABLE public.qa_review_keys(guest_key text,venue_key text);
GRANT SELECT ON public.qa_review_keys TO authenticated;
INSERT INTO public.qa_review_keys SELECT 'review:'||r.id,'venue-received:'||v.id FROM public.reviews r JOIN gd_private.venue_reviews v USING(visit_id) WHERE r.visit_id='30000000-0000-4000-8000-000000000001';
-- Rewind only the target synthetic reviews, not any live clock or data.
UPDATE public.reviews SET status='pending',published_at=NULL,blind_until=now()+interval '1 day' WHERE visit_id='30000000-0000-4000-8000-000000000001';
UPDATE gd_private.venue_reviews SET publish_at=now()+interval '1 day' WHERE visit_id='30000000-0000-4000-8000-000000000001';
SET ROLE authenticated;
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000002',false);
SELECT public.qa_assert((SELECT published_reviews=1 AND positive_reviews=1 FROM public.get_my_dinerpass_counts()),'pending guest review excluded from customer counts');
SELECT public.qa_assert(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.gooddiner_activity_notifications('list','[]')->'items') j CROSS JOIN public.qa_review_keys k WHERE j->>'key'=k.guest_key),'customer feed hides pending guest review');
SELECT public.qa_assert(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.gooddiner_activity_notifications('read',(SELECT jsonb_build_array(guest_key) FROM public.qa_review_keys))->'items') j CROSS JOIN public.qa_review_keys k WHERE j->>'key'=k.guest_key),'read action cannot expose pending review');
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000001',false);
SELECT public.qa_assert((SELECT published_reviews=1 FROM public.get_my_restaurant_counts('20000000-0000-4000-8000-000000000001')),'pending review excluded from restaurant count');
SELECT public.qa_assert(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.gooddiner_activity_notifications('list','[]')->'items') j CROSS JOIN public.qa_review_keys k WHERE j->>'key'=k.venue_key),'merchant feed hides pending venue review');
RESET ROLE;
SELECT public.qa_assert(NOT EXISTS(SELECT 1 FROM gd_private.push_due_events('10000000-0000-4000-8000-000000000002',now()-interval '1 day') f CROSS JOIN public.qa_review_keys k WHERE f.event_key=k.guest_key),'customer push eligibility hides pending review');
SELECT public.qa_assert(NOT EXISTS(SELECT 1 FROM gd_private.push_due_events('10000000-0000-4000-8000-000000000001',now()-interval '1 day') f CROSS JOIN public.qa_review_keys k WHERE f.event_key=k.venue_key),'merchant push eligibility hides pending review');
SELECT public.qa_assert(NOT EXISTS(SELECT 1 FROM gd_private.activity_notification_reads r CROSS JOIN public.qa_review_keys k WHERE r.event_key=k.guest_key),'cannot mark hidden review as read');
UPDATE public.reviews SET blind_until=now()-interval '1 second' WHERE visit_id='30000000-0000-4000-8000-000000000001';
UPDATE gd_private.venue_reviews SET publish_at=now()-interval '1 second' WHERE visit_id='30000000-0000-4000-8000-000000000001';
SELECT gd_private.process_review_lifecycle();
SET ROLE authenticated;
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000002',false);
SELECT public.qa_assert((SELECT published_reviews=2 FROM public.get_my_dinerpass_counts()),'customer count updates after publication');
SELECT public.qa_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(public.gooddiner_activity_notifications('list','[]')->'items') j CROSS JOIN public.qa_review_keys k WHERE j->>'key'=k.guest_key),'customer feed shows published review');
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000001',false);
SELECT public.qa_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(public.gooddiner_activity_notifications('list','[]')->'items') j CROSS JOIN public.qa_review_keys k WHERE j->>'key'=k.venue_key),'merchant feed shows published venue review');
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000003',false);
SELECT public.qa_assert(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.gooddiner_activity_notifications('list','[]')->'items') j CROSS JOIN public.qa_review_keys k WHERE j->>'key' IN (k.guest_key,k.venue_key)),'unrelated account sees neither event');
RESET ROLE;
SELECT public.qa_assert(EXISTS(SELECT 1 FROM gd_private.push_due_events('10000000-0000-4000-8000-000000000002',now()-interval '1 day') f CROSS JOIN public.qa_review_keys k WHERE f.event_key=k.guest_key),'published review eligible for customer push');
SELECT public.qa_assert(EXISTS(SELECT 1 FROM gd_private.push_due_events('10000000-0000-4000-8000-000000000001',now()-interval '1 day') f CROSS JOIN public.qa_review_keys k WHERE f.event_key=k.venue_key),'published venue review eligible for merchant push');
\echo 'PASS publication-dependent counts and notification eligibility; no live pushes sent'
