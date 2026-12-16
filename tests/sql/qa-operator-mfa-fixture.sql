-- QA ONLY. Run after previous review and no-show fixtures and contracts.
-- Synthetic subset for actual ten remaining operator functions; no real user data.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() <> 'gooddiner_qa' THEN RAISE EXCEPTION 'QA database only'; END IF; END $$;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,is_anonymous boolean DEFAULT false,deleted_at timestamptz,banned_until timestamptz);
INSERT INTO auth.users(id,email,email_confirmed_at) SELECT id, 'fixture-'||right(id::text,2)||'@example.invalid',now() FROM public.profiles;
-- Factor metadata only: no TOTP secret, no production account.
CREATE TABLE auth.mfa_factors(user_id uuid NOT NULL,status text NOT NULL,factor_type text NOT NULL);
ALTER TABLE public.profiles ADD COLUMN role text DEFAULT 'customer',ADD COLUMN customer_code text;
UPDATE public.profiles SET customer_code='QA-'||right(id::text,2);
ALTER TABLE public.disputes ADD COLUMN reason text,ADD COLUMN created_at timestamptz DEFAULT now(),ADD COLUMN resolved_at timestamptz;
ALTER TABLE gd_private.venue_review_reports ADD COLUMN resolved_at timestamptz,ADD COLUMN resolution text,ADD COLUMN operator_id uuid,ADD COLUMN decision_note text;
ALTER TABLE gd_private.review_retention_holds ADD COLUMN reason text,ADD COLUMN operator_id uuid,ADD UNIQUE(review_id);
ALTER TABLE gd_private.review_eligibility ADD COLUMN adult_method text,ADD COLUMN adult_operator uuid;
ALTER TABLE gd_private.booking_reputation_grants ADD COLUMN customer_id uuid;
CREATE TABLE gd_private.ai_moderation_daily_quota(day date PRIMARY KEY,calls integer);
CREATE TABLE gd_private.email_news_preferences(user_id uuid PRIMARY KEY,allowed boolean);
CREATE TABLE gd_private.email_campaign_drafts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),created_by uuid,category text,audience text,subject text,body text,service_reason text,created_at timestamptz DEFAULT now());
CREATE TABLE gd_private.restaurant_suspension_audit(restaurant_id uuid,operator_id uuid,suspended boolean,reason text);
CREATE TABLE gd_private.merchant_reputation_rules(restaurant_id uuid,accepted_by uuid,version text);
CREATE TABLE gd_private.reputation_pilot_venues(restaurant_id uuid PRIMARY KEY,admitted_by uuid,evidence text,admitted_at timestamptz DEFAULT now(),revoked_at timestamptz);
CREATE TABLE gd_private.reputation_pilot_audit(restaurant_id uuid,operator_id uuid,admitted boolean,reason text);
CREATE TABLE gd_private.reputation_release(singleton boolean PRIMARY KEY,enabled boolean);
CREATE TABLE gd_private.booking_reputation_release(singleton boolean PRIMARY KEY,enabled boolean);
INSERT INTO gd_private.reputation_release VALUES(true,false);
INSERT INTO gd_private.booking_reputation_release VALUES(true,false);
CREATE TABLE gd_private.reputation_stop_audit(operator_id uuid,reason text,qr_was_enabled boolean,booking_was_enabled boolean);
CREATE TABLE gd_private.reputation_access_log(visit_id uuid);
CREATE TABLE gd_private.booking_reputation_access(id uuid);
CREATE TABLE gd_private.support_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),requester_id uuid,category text,message text,status text DEFAULT 'received',created_at timestamptz DEFAULT now(),reply text,updated_at timestamptz,resolved_by uuid);
CREATE TABLE gd_private.retention_evidence_holds(kind text,record_key text,reason text,until_at timestamptz,operator_id uuid,UNIQUE(kind,record_key));
CREATE TABLE gd_private.operator_audit(action_type text,target_id uuid,operator_label text,decision_note text);
CREATE TABLE gd_private.marketing_reward_ledger(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),restaurant_id uuid,reward_key text,kind text,amount_cents integer,status text,operator_note text,created_at timestamptz DEFAULT now(),delivery_ref text,reviewed_by uuid,reviewed_at timestamptz);
CREATE TABLE gd_private.marketing_founders(restaurant_id uuid);
CREATE TABLE gd_private.marketing_signup_sources(user_id uuid,restaurant_id uuid,channel text);
CREATE TABLE gd_private.stripe_test_invoices(invoice_id text);
CREATE TABLE gd_private.marketing_paid_referrals(invited_restaurant_id uuid PRIMARY KEY,inviter_restaurant_id uuid,invoice_ref text,verified_by uuid,note text);
CREATE TABLE gd_private.visit_tokens(id uuid,customer_id uuid);
CREATE TABLE gd_private.reputation_token_choices(token_id uuid,revoked_at timestamptz);
CREATE TABLE gd_private.review_eligibility_events(customer_id uuid,actor_id uuid,event_kind text,method_or_version text);
CREATE FUNCTION gd_private.reputation_pilot_member(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS(SELECT 1 FROM gd_private.reputation_pilot_venues WHERE restaurant_id=$1 AND revoked_at IS NULL) $$;
CREATE FUNCTION gd_private.marketing_qualified(uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
-- Original ten definitions, needed for the unmodified candidate's fingerprint guard.
CREATE OR REPLACE FUNCTION public.gooddiner_ai_moderation_quota()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=auth.uid()) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 insert into gd_private.ai_moderation_daily_quota(day,calls) values((now() at time zone 'Europe/Rome')::date,1)
 on conflict(day) do update set calls=gd_private.ai_moderation_daily_quota.calls+1 where gd_private.ai_moderation_daily_quota.calls<10;
 return found;
end $function$;

CREATE OR REPLACE FUNCTION public.gooddiner_email_campaigns(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid();cat text:=p_payload->>'category';target_audience text:=p_payload->>'audience';n bigint;draft uuid;
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if p_action in ('preview','save') then
  if cat is null or cat not in ('news','service') or target_audience is null or target_audience not in ('all','customers','merchants') then raise exception 'PARAMETRI_NON_VALIDI';end if;
  select count(distinct lower(u.email)) into n from auth.users u join public.profiles p on p.id=u.id
  where u.email_confirmed_at is not null and u.email is not null and not coalesce(u.is_anonymous,false) and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
  and not exists(select 1 from gd_studio_private.operators o where o.user_id=u.id)
  and (cat='service' or exists(select 1 from gd_private.email_news_preferences e where e.user_id=u.id and e.allowed))
  and (target_audience='all' or (target_audience='merchants' and exists(select 1 from public.restaurants r where r.owner_id=u.id and r.verified_at is not null and r.suspended_at is null)) or (target_audience='customers' and p.role='customer' and not exists(select 1 from public.restaurants r where r.owner_id=u.id)));
  if p_action='preview' then return jsonb_build_object('recipients',n,'transport_ready',false);end if;
  insert into gd_private.email_campaign_drafts(created_by,category,audience,subject,body,service_reason) values(uid,cat,target_audience,btrim(p_payload->>'subject'),btrim(p_payload->>'body'),case when cat='service' then btrim(p_payload->>'service_reason') else null end) returning id into draft;
  return jsonb_build_object('id',draft,'recipients',n,'transport_ready',false);
 elsif p_action='delete' then
  delete from gd_private.email_campaign_drafts where id=(p_payload->>'id')::uuid;
 elsif p_action<>'list' then raise exception 'AZIONE_NON_VALIDA';end if;
 return jsonb_build_object('transport_ready',false,'drafts',coalesce((select jsonb_agg(to_jsonb(q)) from (select id,category,audience,subject,body,service_reason,created_at from gd_private.email_campaign_drafts order by created_at desc,id limit 50) q),'[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION public.gooddiner_operator_restaurants(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); target uuid; decision boolean; reason text; v public.restaurants%rowtype;
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if p_action='list' then return coalesce((select jsonb_agg(to_jsonb(q)) from (select id,name,city,suspended_at from public.restaurants where verified_at is not null and (coalesce(p_payload->>'query','')='' or position(lower(left(p_payload->>'query',100)) in lower(name||' '||city))>0) order by name,id limit 100) q),'[]'::jsonb);end if;
 if p_action<>'set' or jsonb_typeof(p_payload->'suspended') is distinct from 'boolean' then raise exception 'DECISIONE_NON_VALIDA';end if;
 target:=(p_payload->>'id')::uuid;decision:=(p_payload->>'suspended')::boolean;reason:=btrim(coalesce(p_payload->>'reason',''));
 if char_length(reason) not between 10 and 500 then raise exception 'MOTIVAZIONE_RICHIESTA';end if;
 select * into v from public.restaurants where id=target and verified_at is not null for update;
 if not found then raise exception 'LOCALE_NON_DISPONIBILE';end if;
 if decision=(v.suspended_at is not null) then return jsonb_build_object('ok',true,'changed',false);end if;
 update public.restaurants set suspended_at=case when decision then clock_timestamp() else null end where id=target;
 if decision then update gd_private.booking_settings set online_paused=true,updated_at=now() where restaurant_id=target;end if;
 insert into gd_private.restaurant_suspension_audit(restaurant_id,operator_id,suspended,reason) values(target,uid,decision,reason);
 return jsonb_build_object('ok',true,'changed',true);
end $function$;

CREATE OR REPLACE FUNCTION public.gooddiner_reputation_pilot(p_action text DEFAULT 'list'::text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); target uuid; allow boolean; reason text;
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if p_action='set' then
  target:=(p_payload->>'restaurant_id')::uuid;reason:=btrim(coalesce(p_payload->>'reason',''));
  if jsonb_typeof(p_payload->'admit') is distinct from 'boolean' or char_length(reason) not between 10 and 500 then raise exception 'MOTIVAZIONE_RICHIESTA';end if;
  allow:=(p_payload->>'admit')::boolean;
  perform pg_catalog.pg_advisory_xact_lock(712643922);
  if allow then
   if not exists(select 1 from public.restaurants r join gd_private.merchant_reputation_rules a on a.restaurant_id=r.id and a.accepted_by=r.owner_id and a.version='merchant-reputation-rules-v1' where r.id=target and r.verified_at is not null and r.suspended_at is null) then raise exception 'LOCALE_NON_IDONEO';end if;
   if (select count(*) from gd_private.reputation_pilot_venues where revoked_at is null)>=5 and not exists(select 1 from gd_private.reputation_pilot_venues where restaurant_id=target and revoked_at is null) then raise exception 'LIMITE_PILOTA';end if;
   insert into gd_private.reputation_pilot_venues(restaurant_id,admitted_by,evidence) values(target,uid,reason) on conflict(restaurant_id) do update set revoked_at=null,admitted_at=clock_timestamp(),admitted_by=uid,evidence=reason;
  else
   update gd_private.reputation_pilot_venues set revoked_at=clock_timestamp() where restaurant_id=target and revoked_at is null;
   if not found then raise exception 'LOCALE_NON_AMMESSO';end if;
  end if;
  insert into gd_private.reputation_pilot_audit(restaurant_id,operator_id,admitted,reason) values(target,uid,allow,reason);
 elsif p_action<>'list' then raise exception 'AZIONE_NON_VALIDA';end if;
 return jsonb_build_object('qr_enabled',(select enabled from gd_private.reputation_release where singleton),'booking_enabled',(select enabled from gd_private.booking_reputation_release where singleton),'count',(select count(*) from gd_private.reputation_pilot_venues where revoked_at is null),'limit',5,'venues',coalesce((select jsonb_agg(to_jsonb(q)) from (select r.id,r.name,r.city,r.suspended_at,gd_private.reputation_pilot_member(r.id) as eligible,exists(select 1 from gd_private.merchant_reputation_rules a where a.restaurant_id=r.id and a.accepted_by=r.owner_id and a.version='merchant-reputation-rules-v1') as rules_accepted,exists(select 1 from gd_private.reputation_pilot_venues p where p.restaurant_id=r.id and p.revoked_at is null) as admitted from public.restaurants r where r.verified_at is not null order by r.name limit 100) q),'[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION public.gooddiner_retention_hold(p_kind text, p_key text, p_reason text, p_until timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid();
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if p_until is null or p_until<=now() or p_until>now()+interval '12 months' or char_length(btrim(coalesce(p_reason,''))) not between 10 and 500 then raise exception 'ECCEZIONE_NON_VALIDA';end if;
 perform pg_catalog.pg_advisory_xact_lock(712643924);
 if not (case p_kind when 'qr_access' then exists(select 1 from gd_private.reputation_access_log where visit_id::text=p_key) when 'booking_access' then exists(select 1 from gd_private.booking_reputation_access where id::text=p_key) when 'support' then exists(select 1 from gd_private.support_requests where id::text=p_key) when 'visit' then exists(select 1 from public.visits where id::text=p_key) when 'booking' then exists(select 1 from gd_private.bookings where id::text=p_key) else false end) then raise exception 'RECORD_NON_DISPONIBILE';end if;
 insert into gd_private.retention_evidence_holds(kind,record_key,reason,until_at,operator_id) values(p_kind,p_key,btrim(p_reason),p_until,uid) on conflict(kind,record_key) do update set reason=excluded.reason,until_at=excluded.until_at,operator_id=excluded.operator_id;
 return true;
end $function$;

CREATE OR REPLACE FUNCTION public.gooddiner_review_moderation(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); target uuid; note text; decision text; report gd_private.venue_review_reports%rowtype; d public.disputes%rowtype; until_date timestamptz;
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if p_action='list' then return jsonb_build_object(
 'venue_reports',coalesce((select jsonb_agg(to_jsonb(q)) from (select a.id,a.reason,a.created_at,r.rating,r.comment,r.reply,r.restaurant_id from gd_private.venue_review_reports a join gd_private.venue_reviews r on r.id=a.review_id where a.resolved_at is null order by a.created_at limit 100) q),'[]'::jsonb),
 'guest_disputes',coalesce((select jsonb_agg(to_jsonb(q)) from (select a.id,a.reason,a.created_at,r.rating,r.comment,r.restaurant_id from public.disputes a join public.reviews r on r.id=a.review_id where a.status='pending' order by a.created_at limit 100) q),'[]'::jsonb));
 elsif p_action='age_lookup' then
  select p.id into target from public.profiles p where p.customer_code=btrim(p_payload->>'code') and p.id<>uid and not exists(select 1 from public.restaurants where owner_id=p.id);
  if target is null then raise exception 'CLIENTE_NON_VALIDO';end if;
  return jsonb_build_object('id',target,'adult_verified',exists(select 1 from gd_private.review_eligibility where customer_id=target and adult_verified_at is not null));
 elsif p_action='age_record' then
  perform public.record_review_adult_check((p_payload->>'customer_id')::uuid,(p_payload->>'verified')::boolean,p_payload->>'method');
  return jsonb_build_object('ok',true);
 end if;
 target:=(p_payload->>'id')::uuid;note:=btrim(coalesce(p_payload->>'note',''));decision:=p_payload->>'decision';
 if target is null or char_length(note) not between 10 and 500 then raise exception 'MOTIVAZIONE_RICHIESTA';end if;
 if p_action='venue_resolve' then
  if decision is null or decision not in ('keep','remove') then raise exception 'DECISIONE_NON_VALIDA';end if;
  select * into report from gd_private.venue_review_reports where id=target and resolved_at is null for update;
  if not found then raise exception 'SEGNALAZIONE_NON_DISPONIBILE';end if;
  if decision='remove' then update gd_private.venue_reviews set removed_at=clock_timestamp() where id=report.review_id;end if;
  update gd_private.venue_review_reports set resolved_at=clock_timestamp(),resolution=decision,operator_id=uid,decision_note=note where id=target;
 elsif p_action='guest_resolve' then
  if decision is null or decision not in ('keep','remove') then raise exception 'DECISIONE_NON_VALIDA';end if;
  select * into d from public.disputes where id=target and status='pending' for update;
  if not found then raise exception 'CONTESTAZIONE_NON_DISPONIBILE';end if;
  update public.disputes set status=case when decision='remove' then 'accepted' else 'rejected' end,resolved_at=now() where id=target;
  if decision='remove' then update public.reviews set status='removed' where id=d.review_id;end if;
  insert into gd_private.operator_audit(action_type,target_id,operator_label,decision_note) values(case when decision='remove' then 'dispute_accepted' else 'dispute_rejected' end,target,'operator:'||uid::text,note);
 elsif p_action='retention_hold' then
  until_date:=(p_payload->>'until_at')::timestamptz;if until_date is null or until_date<=now() or until_date>now()+interval '12 months' then raise exception 'SCADENZA_NON_VALIDA';end if;
  insert into gd_private.review_retention_holds(review_id,reason,until_at,operator_id) values(target,note,until_date,uid) on conflict(review_id) do update set reason=excluded.reason,until_at=excluded.until_at,operator_id=excluded.operator_id;
 else raise exception 'AZIONE_NON_VALIDA';end if;
 return jsonb_build_object('ok',true);
end $function$;

CREATE OR REPLACE FUNCTION public.gooddiner_stop_reputation(p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); reason text:=btrim(coalesce(p_reason,'')); q boolean; b boolean;
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if char_length(reason) not between 10 and 500 then raise exception 'MOTIVAZIONE_RICHIESTA';end if;
 select enabled into q from gd_private.reputation_release where singleton for update;
 select enabled into b from gd_private.booking_reputation_release where singleton for update;
 update gd_private.reputation_release set enabled=false where singleton;
 update gd_private.booking_reputation_release set enabled=false where singleton;
 insert into gd_private.reputation_stop_audit(operator_id,reason,qr_was_enabled,booking_was_enabled) values(uid,reason,q,b);
 return jsonb_build_object('qr_enabled',false,'booking_enabled',false);
end $function$;

CREATE OR REPLACE FUNCTION public.gooddiner_support(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); msg text; cat text;
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from public.profiles where id=uid) then raise exception 'SUPPORT_LOGIN_REQUIRED';end if;
 if p_action in ('operator_list','operator_resolve') then
  if not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'SUPPORT_OPERATOR_FORBIDDEN';end if;
  if p_action='operator_resolve' then
   msg:=btrim(coalesce(p_payload->>'reply',''));
   if char_length(msg) not between 10 and 1200 then raise exception 'SUPPORT_INVALID';end if;
   update gd_private.support_requests set status='resolved',reply=msg,updated_at=now(),resolved_by=uid where id=(p_payload->>'id')::uuid and status<>'resolved';
   if not found then raise exception 'SUPPORT_INVALID';end if;
  end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by (q.status='resolved'),q.created_at desc) from (select id,category,message,status,created_at,reply from gd_private.support_requests order by (status='resolved'),created_at desc limit 100) q),'[]'::jsonb);
 end if;
 if p_action='create' then
  msg:=btrim(coalesce(p_payload->>'message',''));cat:=p_payload->>'category';
  if cat is null or cat not in ('account','booking','visit','technical','other','business') or char_length(msg) not between 10 and 1200 then raise exception 'SUPPORT_INVALID';end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,9418));
  if (select count(*) from gd_private.support_requests where requester_id=uid and created_at>now()-interval '24 hours')>=5 then raise exception 'SUPPORT_RATE_LIMIT';end if;
  insert into gd_private.support_requests(requester_id,category,message) values(uid,cat,msg);
 elsif p_action<>'list' or p_action is null then raise exception 'SUPPORT_INVALID';end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc) from (select id,category,message,status,created_at,reply from gd_private.support_requests where requester_id=uid order by created_at desc limit 50) q),'[]'::jsonb);
end $function$;

CREATE OR REPLACE FUNCTION public.marketing_rewards_operator(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); target uuid; src uuid; invoice text; note text; delivery text; rowdata gd_private.marketing_reward_ledger%rowtype; decision text;
begin
 if u is null or not exists(select 1 from gd_studio_private.operators o join auth.users a on a.id=o.user_id where o.user_id=u and a.email_confirmed_at is not null and not coalesce(a.is_anonymous,false)) then raise exception 'STUDIO_ACCESS_DENIED';end if;
 if p_action='verify_payment' then
 target:=(p_payload->>'restaurant_id')::uuid;invoice:=btrim(p_payload->>'invoice_ref');note:=btrim(p_payload->>'note');
 if invoice is null or invoice !~ '^in_[A-Za-z0-9]{8,100}$' or note is null or length(note) not between 10 and 500 or p_payload->>'live_verified'<>'true' or p_payload->>'live_verified' is null then raise exception 'LIVE_PAYMENT_EVIDENCE_REQUIRED';end if;
 if exists(select 1 from gd_private.stripe_test_invoices where invoice_id=invoice) then raise exception 'TEST_INVOICE_NOT_ALLOWED';end if;
 select s.restaurant_id into src from public.restaurants r join gd_private.marketing_signup_sources s on s.user_id=r.owner_id and s.channel='merchant' join gd_private.merchant_licenses l on l.restaurant_id=r.id and l.status='active' and l.active_until>now() where r.id=target and r.verified_at is not null and r.suspended_at is null and s.restaurant_id<>r.id;
 if not found then raise exception 'REFERRAL_NOT_ELIGIBLE';end if;
 insert into gd_private.marketing_paid_referrals(invited_restaurant_id,inviter_restaurant_id,invoice_ref,verified_by,note) values(target,src,invoice,u,note) on conflict(invited_restaurant_id) do nothing;
 elsif p_action='review' then
 target:=(p_payload->>'id')::uuid;decision:=p_payload->>'decision';note:=btrim(p_payload->>'note');
 if decision is null or decision not in ('approved','rejected') or note is null or length(note) not between 10 and 500 then raise exception 'DECISION_REQUIRED';end if;
 select * into rowdata from gd_private.marketing_reward_ledger where id=target and status='requested' for update;
 if not found then raise exception 'REWARD_NOT_PENDING';end if;
 if decision='approved' and not (case rowdata.reward_key when 'guest25' then gd_private.marketing_qualified(rowdata.restaurant_id)>=25 when 'guest50' then gd_private.marketing_qualified(rowdata.restaurant_id)>=50 when 'guest100' then gd_private.marketing_qualified(rowdata.restaurant_id)>=100 else exists(select 1 from gd_private.marketing_paid_referrals where inviter_restaurant_id=rowdata.restaurant_id and 'merchant:'||invited_restaurant_id::text=rowdata.reward_key) end) then raise exception 'REWARD_NO_LONGER_ELIGIBLE';end if;
 update gd_private.marketing_reward_ledger set status=decision,reviewed_by=u,reviewed_at=now(),operator_note=note where id=target;
 elsif p_action='record_delivery' then
 target:=(p_payload->>'id')::uuid;delivery:=btrim(p_payload->>'delivery_ref');note:=btrim(p_payload->>'note');
 if delivery is null or delivery !~ '^(cbtxn_|cn_|in_)[A-Za-z0-9]{8,100}$' or note is null or length(note) not between 10 and 500 or p_payload->>'live_verified' is distinct from 'true' then raise exception 'LIVE_DELIVERY_EVIDENCE_REQUIRED';end if;
 if exists(select 1 from gd_private.stripe_test_invoices where invoice_id=delivery) then raise exception 'TEST_INVOICE_NOT_ALLOWED';end if;
 update gd_private.marketing_reward_ledger set status='delivered',delivery_ref=delivery,reviewed_by=u,reviewed_at=now(),operator_note=note where id=target and status='approved';
 if not found then raise exception 'REWARD_NOT_APPROVED';end if;
 elsif p_action<>'list' then raise exception 'STUDIO_ACTION_INVALID';end if;
 return jsonb_build_object('founders',(select count(*) from gd_private.marketing_founders),'referred',coalesce((select jsonb_agg(to_jsonb(x)) from (select r.id,r.name,r.city,src.name inviter,l.status as license_status,(pr.invited_restaurant_id is not null) as payment_verified from gd_private.marketing_signup_sources s join public.restaurants r on r.owner_id=s.user_id join public.restaurants src on src.id=s.restaurant_id left join gd_private.merchant_licenses l on l.restaurant_id=r.id left join gd_private.marketing_paid_referrals pr on pr.invited_restaurant_id=r.id where s.channel='merchant' and r.verified_at is not null and r.suspended_at is null order by r.verified_at desc limit 200) x),'[]'::jsonb),'rewards',coalesce((select jsonb_agg(to_jsonb(x)) from (select l.id,r.name,l.reward_key,l.kind,l.amount_cents,l.status,l.operator_note,l.created_at,l.delivery_ref from gd_private.marketing_reward_ledger l join public.restaurants r on r.id=l.restaurant_id order by (l.status='requested') desc,l.created_at desc limit 200) x),'[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION public.record_review_adult_check(p_customer uuid, p_verified boolean, p_method text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();
begin
 if actor is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=actor) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if p_verified is null or (p_verified and (p_method is null or p_method not in ('operator_in_person','operator_remote'))) or (not p_verified and p_method is not null) then raise exception 'VERIFICA_NON_VALIDA';end if;
 if p_customer=actor or not exists(select 1 from public.profiles where id=p_customer) or exists(select 1 from public.restaurants where owner_id=p_customer) then raise exception 'CLIENTE_NON_VALIDO';end if;
 perform 1 from public.profiles where id=p_customer for update;
 insert into gd_private.review_eligibility(customer_id) values(p_customer) on conflict do nothing;
 if p_verified then
  update gd_private.review_eligibility set adult_verified_at=coalesce(adult_verified_at,clock_timestamp()),adult_method=p_method,adult_operator=actor where customer_id=p_customer;
 else
  update gd_private.review_eligibility set adult_verified_at=null,adult_method=null,adult_operator=actor where customer_id=p_customer;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_customer::text,9412));
  update gd_private.reputation_token_choices c set revoked_at=clock_timestamp() from gd_private.visit_tokens t where t.id=c.token_id and t.customer_id=p_customer and c.revoked_at is null;
  update gd_private.booking_reputation_grants set revoked_at=clock_timestamp() where customer_id=p_customer and revoked_at is null;
 end if;
 insert into gd_private.review_eligibility_events(customer_id,actor_id,event_kind,method_or_version) values(p_customer,actor,case when p_verified then 'adult_verified' else 'adult_revoked' end,p_method);
end $function$;

-- Restore the two original functions already replaced by the preceding contract
-- in CI before applying the full 12-function candidate. The originals are appended by the generator.
CREATE OR REPLACE FUNCTION public.gooddiner_no_show_feedback(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.gooddiner_privacy_operator_queue()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=auth.uid()) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 return jsonb_build_object('pending',(select count(*) from public.privacy_requests where status in ('received','in_review')),'items',coalesce((select jsonb_agg(to_jsonb(q)) from (select r.id,r.request_kind,r.status,r.created_at,r.created_at+interval '1 month' as initial_due_at,r.created_at+interval '1 month'<=now() as due_or_overdue,r.details from public.privacy_requests r where r.status in ('received','in_review') order by r.created_at,r.id limit 100) q),'[]'::jsonb));
end $function$;
REVOKE ALL ON FUNCTION public.gooddiner_ai_moderation_quota() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gooddiner_ai_moderation_quota() TO authenticated;
REVOKE ALL ON FUNCTION public.gooddiner_email_campaigns(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gooddiner_email_campaigns(text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.gooddiner_operator_restaurants(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gooddiner_operator_restaurants(text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.gooddiner_reputation_pilot(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gooddiner_reputation_pilot(text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.gooddiner_retention_hold(text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gooddiner_retention_hold(text,text,text,timestamptz) TO authenticated;
REVOKE ALL ON FUNCTION public.gooddiner_review_moderation(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gooddiner_review_moderation(text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.gooddiner_stop_reputation(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gooddiner_stop_reputation(text) TO authenticated;
REVOKE ALL ON FUNCTION public.gooddiner_support(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gooddiner_support(text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.marketing_rewards_operator(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.marketing_rewards_operator(text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.record_review_adult_check(uuid,boolean,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.record_review_adult_check(uuid,boolean,text) TO authenticated;
