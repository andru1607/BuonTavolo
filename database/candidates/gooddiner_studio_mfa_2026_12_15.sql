-- CANDIDATE ONLY. Separate from 12 public RPCs; requires real Auth and recovery test.
-- Guard only studio_stats in booking_schedule, preserving merchant and customer paths.
-- Existing role, ownership and grant checks remain unchanged. No billing activation.
begin;
set local lock_timeout='3s';
-- Fail closed if enforcement would lock out a registered operator.
-- Do not infer recovery readiness from enrollment alone.
lock table gd_studio_private.operators,auth.mfa_factors in share mode;
do $guard$
begin
 if not exists(select 1 from gd_studio_private.operators) or exists(
  select 1 from gd_studio_private.operators o where not exists(
   select 1 from auth.mfa_factors f where f.user_id=o.user_id and f.status='verified' and f.factor_type='totp'
  )
 ) then raise exception 'OPERATOR_TOTP_ENROLLMENT_REQUIRED';end if;
 if coalesce(md5(pg_get_functiondef(to_regprocedure('gd_private.billing_finance(integer)'))),'') <> 'd8ab1d0af30929ef856296c10c5c0a54' then raise exception 'SCHEMA_DRIFT_billing_finance';end if;
 if coalesce(md5(pg_get_functiondef(to_regprocedure('gd_private.billing_lab(text,jsonb)'))),'') <> '4787ceef6d8245b27835b4c5e96f1a8a' then raise exception 'SCHEMA_DRIFT_billing_lab';end if;
 if coalesce(md5(pg_get_functiondef(to_regprocedure('gd_private.billing_pilot(text,jsonb)'))),'') <> '0980bb980a27548602733392929b5669' then raise exception 'SCHEMA_DRIFT_billing_pilot';end if;
 if coalesce(md5(pg_get_functiondef(to_regprocedure('gd_private.booking_schedule(text,jsonb)'))),'') <> 'ee35b3dcbff27ef61279976cd8c95ec4' then raise exception 'SCHEMA_DRIFT_booking_schedule';end if;
 if coalesce(md5(pg_get_functiondef(to_regprocedure('gd_studio_private.editions(text,jsonb)'))),'') <> '4763d25657b1297633ba6573323145af' then raise exception 'SCHEMA_DRIFT_editions';end if;
 if coalesce(md5(pg_get_functiondef(to_regprocedure('gd_studio_private.run(text,jsonb)'))),'') <> 'c237810018e90bb2e15a0e9cf09c7614' then raise exception 'SCHEMA_DRIFT_run';end if;
end $guard$;
CREATE OR REPLACE FUNCTION gd_private.billing_finance(p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); since timestamptz;
begin
 if actor is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=actor) then raise exception 'STUDIO_ACCESS_DENIED';end if;
 if coalesce(auth.jwt()->>'aal','') <> 'aal2' then raise exception 'MFA_OPERATORE_RICHIESTA';end if;
 if p_days is null or p_days not in (7,30,90,365) then raise exception 'BILLING_TEST_INVALID';end if;
 since:=now()-make_interval(days=>p_days);
 return jsonb_build_object('environment','sandbox','generated_at',now(),'days',p_days,'stats',(select jsonb_build_object(
 'active',count(*) filter(where subscription_status='active'),'trialing',count(*) filter(where subscription_status='trialing'),
 'paid_active',count(*) filter(where subscription_status='active' and payment_status='paid' and period_end>now()),
 'mrr_nominal_cents',coalesce(round(sum(case when plan_code='annual' then 29900::numeric/12 else 2990 end) filter(where subscription_status='active' and payment_status='paid' and period_end>now())),0),
 'past_due',count(*) filter(where subscription_status in ('past_due','unpaid','incomplete')),
 'cancel_scheduled',count(*) filter(where cancel_at_period_end and subscription_status in ('active','trialing','past_due')),
 'cancelled',count(*) filter(where subscription_status='canceled'),
 'renewals_30d',count(*) filter(where subscription_status='active' and not cancel_at_period_end and period_end>now() and period_end<=now()+interval '30 days'),
 'total',count(*),'last_sync',max(last_sync)) from gd_private.stripe_test_runs),
 'invoices',(select jsonb_build_object('paid_cents',coalesce(sum(amount_paid) filter(where status='paid' and paid_at>=since),0),'paid_count',count(*) filter(where status='paid' and paid_at>=since),'open_cents',coalesce(sum(amount_remaining) filter(where status in ('open','uncollectible')),0),'open_count',count(*) filter(where status in ('open','uncollectible'))) from gd_private.stripe_test_invoices),
 'history',(select coalesce(jsonb_agg(to_jsonb(q) order by q.issued_at desc),'[]'::jsonb) from (select i.invoice_id,i.status,i.amount_paid,i.amount_due,i.amount_remaining,i.issued_at,i.paid_at,i.billing_reason,coalesce(r.name,'Laboratorio Studio') as label from gd_private.stripe_test_invoices i join gd_private.stripe_test_runs b on b.id=i.run_id left join public.restaurants r on r.id=b.restaurant_id where i.issued_at>=since or i.paid_at>=since order by i.issued_at desc limit 100) q),
 'subscriptions',(select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc),'[]'::jsonb) from (select b.id,coalesce(r.name,'Laboratorio Studio') as label,b.created_at,b.subscription_status,b.payment_status,b.period_end,b.cancel_at_period_end,b.last_sync,b.plan_code,b.trial_end from gd_private.stripe_test_runs b left join public.restaurants r on r.id=b.restaurant_id order by b.created_at desc limit 100) q));
end $function$;

CREATE OR REPLACE FUNCTION gd_private.billing_lab(p_action text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid();rid uuid;venue uuid;r gd_private.stripe_test_runs%rowtype;
begin
 if actor is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=actor) then raise exception 'STUDIO_ACCESS_DENIED';end if;
 if coalesce(auth.jwt()->>'aal','') <> 'aal2' then raise exception 'MFA_OPERATORE_RICHIESTA';end if;
 if p_action='prepare' then
  venue:=null;
  if venue is not null and not exists(select 1 from public.restaurants where id=venue and owner_id=actor and verified_at is not null and suspended_at is null) then raise exception 'BILLING_TEST_FORBIDDEN';end if;
  if (select count(*) from gd_private.stripe_test_runs where operator_id=actor and created_at>now()-interval '1 hour')>=5 then raise exception 'BILLING_TEST_LIMIT';end if;
  perform 1 from auth.users where id=actor for update;
 if coalesce(p_payload->>'plan','monthly') not in ('monthly','annual') or coalesce(p_payload->>'trial_days','0') not in ('0','14') then raise exception 'BILLING_TEST_INVALID';end if;
 if coalesce(p_payload->>'trial_days','0')='14' and exists(select 1 from gd_private.stripe_test_runs where operator_id=actor and restaurant_id is null and trial_requested and (subscription_id is not null or created_at>now()-interval '35 minutes')) then raise exception 'BILLING_TRIAL_USED';end if;
 insert into gd_private.stripe_test_runs(operator_id,restaurant_id,plan_code,trial_requested) values(actor,venue,coalesce(p_payload->>'plan','monthly'),coalesce(p_payload->>'trial_days','0')='14') returning id into rid;
  return jsonb_build_object('id',rid);
 elsif p_action='list' then
  return (select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc),'[]'::jsonb) from (select id,restaurant_id,created_at,checkout_id,subscription_id,subscription_status,payment_status,period_end,last_sync,plan_code,trial_requested,trial_end,cancel_at_period_end from gd_private.stripe_test_runs where operator_id=actor order by created_at desc limit 30) q);
 elsif p_action='get' then
  select * into r from gd_private.stripe_test_runs where id=(p_payload->>'id')::uuid and operator_id=actor;
  if not found then raise exception 'BILLING_TEST_FORBIDDEN';end if;
  return jsonb_build_object('id',r.id,'checkout_id',r.checkout_id,'subscription_id',r.subscription_id,'customer_id',r.customer_id,'subscription_status',r.subscription_status,'plan_code',r.plan_code,'trial_requested',r.trial_requested);
 else raise exception 'BILLING_TEST_INVALID';end if;
end $function$;

CREATE OR REPLACE FUNCTION gd_private.billing_pilot(p_action text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); venue uuid:=nullif(p_payload->>'restaurant_id','')::uuid; r gd_private.stripe_test_runs%rowtype; rid uuid;
begin
 if actor is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=actor) then raise exception 'BILLING_PILOT_FORBIDDEN';end if;
 if coalesce(auth.jwt()->>'aal','') <> 'aal2' then raise exception 'MFA_OPERATORE_RICHIESTA';end if;
 if not exists(select 1 from public.restaurants where id=venue and owner_id=actor and verified_at is not null and suspended_at is null) then raise exception 'BILLING_PILOT_FORBIDDEN';end if;
 if p_action='list' then
 return (select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc),'[]'::jsonb) from (select id,created_at,subscription_status,payment_status,period_end,last_sync,plan_code,trial_requested,trial_end,cancel_at_period_end, ((subscription_status='active' and payment_status='paid' and coalesce(period_end>now(),false)) or (subscription_status='trialing' and coalesce(trial_end>now(),false))) as test_access, (subscription_id is not null) as has_subscription, (subscription_status in ('active','trialing','past_due','unpaid','paused','incomplete') or (subscription_status='not_started' and created_at>now()-interval '35 minutes')) as blocks_checkout from gd_private.stripe_test_runs where operator_id=actor and restaurant_id=venue order by created_at desc limit 30) q);
 elsif p_action='prepare' then
 perform 1 from public.restaurants where id=venue and owner_id=actor and verified_at is not null and suspended_at is null for update;
 if not found then raise exception 'BILLING_PILOT_FORBIDDEN';end if;
 if exists(select 1 from gd_private.stripe_test_runs where operator_id=actor and restaurant_id=venue and (subscription_status in ('active','trialing','past_due','unpaid','paused','incomplete') or (subscription_status='not_started' and created_at>now()-interval '35 minutes'))) then raise exception 'BILLING_PILOT_ALREADY_OPEN';end if;
 if (select count(*) from gd_private.stripe_test_runs where operator_id=actor and created_at>now()-interval '1 hour')>=5 then raise exception 'BILLING_TEST_LIMIT';end if;
 perform 1 from auth.users where id=actor for update;
 if coalesce(p_payload->>'plan','monthly') not in ('monthly','annual') or coalesce(p_payload->>'trial_days','0') not in ('0','14') then raise exception 'BILLING_TEST_INVALID';end if;
 if coalesce(p_payload->>'trial_days','0')='14' and exists(select 1 from gd_private.stripe_test_runs where operator_id=actor and restaurant_id=venue and trial_requested and (subscription_id is not null or created_at>now()-interval '35 minutes')) then raise exception 'BILLING_TRIAL_USED';end if;
 insert into gd_private.stripe_test_runs(operator_id,restaurant_id,plan_code,trial_requested) values(actor,venue,coalesce(p_payload->>'plan','monthly'),coalesce(p_payload->>'trial_days','0')='14') returning id into rid;return jsonb_build_object('id',rid);
 elsif p_action='get' then
 select * into r from gd_private.stripe_test_runs where id=(p_payload->>'id')::uuid and operator_id=actor and restaurant_id=venue;
 if not found then raise exception 'BILLING_PILOT_FORBIDDEN';end if;
 return jsonb_build_object('id',r.id,'checkout_id',r.checkout_id,'subscription_id',r.subscription_id,'customer_id',r.customer_id,'subscription_status',r.subscription_status,'plan_code',r.plan_code,'trial_requested',r.trial_requested);
 else raise exception 'BILLING_TEST_INVALID';end if;
end $function$;

CREATE OR REPLACE FUNCTION gd_private.booking_schedule(p_action text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); venue uuid; s gd_private.booking_settings%rowtype; d date; cap integer; dur integer; windows jsonb; w jsonb; n integer; blocked integer; close_day boolean; party_size integer; result jsonb;
begin
 if actor is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from public.profiles where id=actor) then raise exception 'BOOKING_LOGIN_REQUIRED'; end if;
 if p_action in ('schedule_get','schedule_set','override_set','override_delete') then
  venue:=(p_payload->>'restaurant_id')::uuid;perform gd_private.assert_merchant_access(venue,actor);
  insert into gd_private.booking_settings(restaurant_id) values(venue) on conflict do nothing;
  select * into s from gd_private.booking_settings where restaurant_id=venue for update;
  if p_action='schedule_set' then
   cap:=(p_payload->>'capacity')::integer;dur:=(p_payload->>'duration')::integer;windows:=p_payload->'windows';
   if cap is null or cap not between 1 and 500 or dur is null or dur not between 30 and 240 or dur%30<>0 or windows is null or jsonb_typeof(windows)<>'array' or jsonb_array_length(windows)>14 then raise exception 'SCHEDULE_INVALID';end if;
   for w in select * from jsonb_array_elements(windows) loop
    if coalesce(w->>'day','') !~ '^[1-7]$' or coalesce(w->>'from','') !~ '^([01][0-9]|2[0-3]):(00|30)$' or coalesce(w->>'to','') !~ '^([01][0-9]|2[0-3]):(00|30)$' or (w->>'to')::time-(w->>'from')::time<make_interval(mins=>dur) then raise exception 'SCHEDULE_INVALID';end if;
   end loop;
   if exists(select 1 from jsonb_array_elements(windows) with ordinality a(w,i) join jsonb_array_elements(windows) with ordinality b(w,i) on a.i<b.i and a.w->>'day'=b.w->>'day' and (a.w->>'from')::time<(b.w->>'to')::time and (b.w->>'from')::time<(a.w->>'to')::time) then raise exception 'SCHEDULE_INVALID';end if;
   update gd_private.booking_settings set capacity=cap,duration_minutes=dur,service_windows=windows,updated_at=now() where restaurant_id=venue;
  elsif p_action in ('override_set','override_delete') then
   d:=(p_payload->>'day')::date;
   if d is null or d<(now() at time zone 'Europe/Rome')::date or d>(now() at time zone 'Europe/Rome')::date+90 then raise exception 'SCHEDULE_INVALID';end if;
   if p_action='override_delete' then delete from gd_private.booking_day_overrides where restaurant_id=venue and day=d;
   else blocked:=(p_payload->>'blocked')::integer;close_day:=(p_payload->>'closed')::boolean;
    if blocked is null or blocked not between 0 and 500 or close_day is null then raise exception 'SCHEDULE_INVALID';end if;
    insert into gd_private.booking_day_overrides(restaurant_id,day,closed,blocked_covers) values(venue,d,close_day,blocked) on conflict(restaurant_id,day) do update set closed=excluded.closed,blocked_covers=excluded.blocked_covers;
   end if;
  end if;
  select * into s from gd_private.booking_settings where restaurant_id=venue;
  return jsonb_build_object('capacity',s.capacity,'duration',s.duration_minutes,'windows',s.service_windows,'overrides',(select coalesce(jsonb_agg(jsonb_build_object('day',x.day,'closed',x.closed,'blocked',x.blocked_covers) order by x.day),'[]'::jsonb) from gd_private.booking_day_overrides x where x.restaurant_id=venue and x.day>=(now() at time zone 'Europe/Rome')::date));
 elsif p_action='slots' then
  venue:=(p_payload->>'restaurant_id')::uuid;d:=(p_payload->>'day')::date;party_size:=(p_payload->>'party')::integer;
  if d is null or d<(now() at time zone 'Europe/Rome')::date or d>(now() at time zone 'Europe/Rome')::date+90 or party_size is null or party_size not between 1 and 30 then raise exception 'SCHEDULE_INVALID';end if;
  select bs.* into s from gd_private.booking_settings bs join public.restaurants r on r.id=bs.restaurant_id join gd_private.merchant_licenses l on l.restaurant_id=r.id where bs.restaurant_id=venue and bs.enabled and not bs.online_paused and r.verified_at is not null and r.suspended_at is null and l.status in ('trialing','active') and l.active_until>now() and r.owner_id<>actor;
  if not found or party_size>s.max_party then return '[]'::jsonb;end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('starts_at',q.t,'label',to_char(q.t at time zone 'Europe/Rome','HH24:MI'),'remaining',q.remaining) order by q.t),'[]'::jsonb) from (
   select t,gd_private.booking_remaining(venue,t,null) remaining from generate_series(d::timestamp at time zone 'Europe/Rome',(d+1)::timestamp at time zone 'Europe/Rome'-interval '30 minutes',interval '30 minutes') t where t>=now()+interval '15 minutes' and t<=now()+interval '90 days'
  ) q where q.remaining>=party_size);
 elsif p_action='notices' then
  return jsonb_build_object('unread',(select count(*) from gd_private.booking_notifications where recipient_id=actor and read_at is null),'items',(select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc),'[]'::jsonb) from (select n.id,n.booking_id,n.kind,n.created_at,n.read_at,b.starts_at,b.party,r.name as restaurant_name from gd_private.booking_notifications n join gd_private.bookings b on b.id=n.booking_id join public.restaurants r on r.id=b.restaurant_id where n.recipient_id=actor order by n.created_at desc limit 50) q),'reminders',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'restaurant_name',r.name,'starts_at',b.starts_at,'party',b.party) order by b.starts_at),'[]'::jsonb) from gd_private.bookings b join public.restaurants r on r.id=b.restaurant_id where b.customer_id=actor and b.status='confirmed' and b.starts_at between now() and now()+interval '24 hours'));
 elsif p_action='notices_read' then
  update gd_private.booking_notifications set read_at=now() where recipient_id=actor and read_at is null;return '{"ok":true}'::jsonb;
 elsif p_action='studio_stats' then
  if not exists(select 1 from gd_studio_private.operators where user_id=actor) then raise exception 'STUDIO_ACCESS_DENIED';end if;
 if coalesce(auth.jwt()->>'aal','') <> 'aal2' then raise exception 'MFA_OPERATORE_RICHIESTA';end if;
  return jsonb_build_object('total',(select count(*) from gd_private.bookings),'pending',(select count(*) from gd_private.bookings where status='pending' and starts_at>now()),'confirmed',(select count(*) from gd_private.bookings where status='confirmed' and starts_at>now()),'completed',(select count(*) from gd_private.bookings where status='completed'),'no_show',(select count(*) from gd_private.bookings where status='no_show'),'discounted',(select count(*) from gd_private.bookings where discount_percent is not null),'covers',(select coalesce(sum(party),0) from gd_private.bookings where status='confirmed' and starts_at>now()),'venues',(select count(*) from gd_private.booking_settings where enabled and capacity>0));
 else raise exception 'BOOKING_INVALID';end if;
end $function$;

CREATE OR REPLACE FUNCTION gd_studio_private.editions(p_action text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); c text; title text; kind text; th text; goal integer; price integer; publish boolean; old gd_private.dinerpass_catalog%rowtype; jpg bytea; encoded text;
begin
 if uid is null or not exists(select 1 from gd_studio_private.operators o join auth.users u on u.id=o.user_id where o.user_id=uid and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)) then raise exception 'STUDIO_ACCESS_DENIED' using errcode='42501';end if;
 if coalesce(auth.jwt()->>'aal','') <> 'aal2' then raise exception 'MFA_OPERATORE_RICHIESTA';end if;
 if p_action='list' then
 return coalesce((select jsonb_agg(jsonb_build_object('code',d.code,'name',d.name,'threshold',d.threshold,'theme',d.theme,'enabled',d.enabled,'kind',d.edition_kind,'price_cents',d.price_cents,'artwork_revision',a.revision,'unlocks',(select count(*) from gd_private.dinerpass_unlocks u where u.code=d.code)) order by d.enabled desc,d.threshold,d.code) from gd_private.dinerpass_catalog d left join gd_private.dinerpass_artwork a on a.code=d.code),'[]'::jsonb);
 end if;
 c:=p_payload->>'code';
 if c is null or c !~ '^[a-z0-9-]{1,40}$' then raise exception 'CODICE_EDIZIONE_NON_VALIDO';end if;
 if p_action='artwork' then return (select jsonb_build_object('jpeg',replace(encode(a.jpeg,'base64'),E'\n','')) from gd_private.dinerpass_artwork a where a.code=c);end if;
 if p_action<>'save' then raise exception 'STUDIO_ACTION_INVALID';end if;
 perform pg_catalog.pg_advisory_xact_lock(9432);
 select * into old from gd_private.dinerpass_catalog where code=c for update;
 title:=btrim(p_payload->>'name');kind:=p_payload->>'kind';th:=p_payload->>'theme';goal:=(p_payload->>'threshold')::integer;price:=(p_payload->>'price_cents')::integer;publish:=coalesce((p_payload->>'publish')::boolean,false);
 if title is null or char_length(title) not between 1 and 60 or kind is null or kind not in ('achievement','paid') or th is null or th not in ('original','explorer','connoisseur','icon','legend') or goal is null or goal not between 0 and 10000 then raise exception 'PARAMETRI_EDIZIONE_NON_VALIDI';end if;
 if kind='paid' then
 if price is null or price not between 99 and 9999 or publish then raise exception 'EDIZIONE_PAGAMENTO_SOLO_BOZZA';end if;
 goal:=0;
 else price:=null;end if;
 if old.code is null then
 if (select count(*) from gd_private.dinerpass_catalog)>=100 then raise exception 'CATALOGO_PIENO';end if;
 if kind='achievement' and goal=0 then raise exception 'TRAGUARDO_MINIMO_UNO';end if;
 else
 if old.enabled and (not publish or old.threshold<>goal or old.edition_kind<>kind) then raise exception 'REGOLA_EDIZIONE_PUBBLICATA_IMMUTABILE';end if;
 end if;
 encoded:=p_payload->>'jpeg';
 if encoded is not null then
 if char_length(encoded)>200000 or encoded !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception 'IMMAGINE_NON_VALIDA';end if;
 jpg:=decode(encoded,'base64');
 if octet_length(jpg) not between 100 and 150000 or substring(jpg from 1 for 3)<>decode('ffd8ff','hex') or substring(jpg from octet_length(jpg)-1 for 2)<>decode('ffd9','hex') then raise exception 'IMMAGINE_NON_VALIDA';end if;
 end if;
 insert into gd_private.dinerpass_catalog(code,name,threshold,theme,enabled,edition_kind,price_cents) values(c,title,goal,th,publish,kind,price)
 on conflict(code) do update set name=excluded.name,threshold=excluded.threshold,theme=excluded.theme,enabled=excluded.enabled,edition_kind=excluded.edition_kind,price_cents=excluded.price_cents;
 if jpg is not null then insert into gd_private.dinerpass_artwork(code,jpeg) values(c,jpg) on conflict(code) do update set jpeg=excluded.jpeg,revision=gen_random_uuid();end if;
 insert into gd_studio_private.audit(actor,action,target) values(uid,'edition_save',c);
 return jsonb_build_object('ok',true);
end $function$;

CREATE OR REPLACE FUNCTION gd_studio_private.run(p_action text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 actor uuid := auth.uid();
 label text;
 target uuid;
 note text;
 code text;
 hours integer;
 decision boolean;
 outdata jsonb;
begin
 if actor is null or not exists(select 1 from gd_studio_private.operators o join auth.users u on u.id=o.user_id where o.user_id=actor and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)) then
  raise exception 'STUDIO_ACCESS_DENIED' using errcode='42501';
 end if;
 if coalesce(auth.jwt()->>'aal','') <> 'aal2' then raise exception 'MFA_OPERATORE_RICHIESTA';end if;
 label := 'Studio:'||actor::text;
 if p_action='dashboard' then
  return jsonb_build_object(
   'stats',jsonb_build_object('customers',(select count(*) from public.profiles where role='customer'),'merchants',(select count(*) from public.profiles where role='merchant'),'restaurants',(select count(*) from public.restaurants),'pending',(select count(*) from public.merchant_applications where status='pending'),'visits',(select count(*) from public.visits),'reviews',(select count(*) from public.reviews),'disputes',(select count(*) from public.disputes where status='pending'),'privacy',(select count(*) from public.privacy_requests where status in ('received','in_review')),'invites',(select count(*) from gd_private.signup_invites where purpose='merchant' and used_at is null and expires_at>now()),'new7',(select count(*) from public.profiles where created_at>=now()-interval '7 days')),
   'trend',(select coalesce(jsonb_agg(jsonb_build_object('day',d::date,'accounts',(select count(*) from public.profiles where created_at>=d and created_at<d+interval '1 day'),'visits',(select count(*) from public.visits where checked_in_at>=d and checked_in_at<d+interval '1 day')) order by d),'[]'::jsonb) from generate_series(date_trunc('day',now())-interval '13 days',date_trunc('day',now()),interval '1 day') d),
   'applications',(select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) from (select a.id,a.restaurant_name,a.city,a.status,a.created_at,a.reviewed_at,(u.email_confirmed_at is not null) as email_verified from public.merchant_applications a join auth.users u on u.id=a.applicant_id order by (a.status='pending') desc,a.created_at desc limit 200) q),
   'invites',(select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) from (select id,created_at,expires_at,used_at,case when used_at is not null then 'used' when expires_at<=now() then 'expired' else 'active' end status from gd_private.signup_invites where purpose='merchant' order by created_at desc limit 200) q),
   'restaurants',(select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) from (select r.id,r.name,r.city,r.verified_at,r.suspended_at,l.status as license_status,l.active_until from public.restaurants r left join gd_private.merchant_licenses l on l.restaurant_id=r.id order by r.created_at desc limit 200) q),
   'disputes',(select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) from (select id,review_id,reason,status,created_at from public.disputes order by (status='pending') desc,created_at desc limit 100) q),
   'privacy',(select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) from (select id,request_kind,status,created_at from public.privacy_requests order by (status in ('received','in_review')) desc,created_at desc limit 100) q),
   'leads',(select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) from (select id,restaurant_name,city,status,created_at,contact_requested from public.business_pilot_leads order by created_at desc limit 100) q),
   'audit',(select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) from (select a.action,a.target,a.created_at from gd_studio_private.audit a order by a.id desc limit 100) q)
  );
 elsif p_action='invite_create' then
  hours := coalesce((p_payload->>'hours')::integer,168);
  code:=gd_private.create_signup_invite('merchant',label,hours);
  insert into gd_studio_private.audit(actor,action) values(actor,p_action);
  return jsonb_build_object('code',code);
 elsif p_action='invite_revoke' then
  target:=(p_payload->>'id')::uuid;
  update gd_private.signup_invites set expires_at=greatest(created_at+interval '1 microsecond',now()) where id=target and purpose='merchant' and used_at is null and expires_at>now();
  if not found then raise exception 'INVITO_NON_ATTIVO'; end if;
 elsif p_action in ('application_decide','dispute_decide','privacy_close','license_set') then
  target:=(p_payload->>'id')::uuid;
  note:=btrim(p_payload->>'note');
  if note is null or char_length(note) not between 10 and 500 then raise exception 'MOTIVAZIONE_OBBLIGATORIA'; end if;
  if p_action='license_set' then
   perform gd_private.set_merchant_license(target,p_payload->>'status',(p_payload->>'until')::timestamptz,label,note);
  else
   decision:=(p_payload->>'decision')::boolean;
   if decision is null then raise exception 'DECISIONE_OBBLIGATORIA'; end if;
   if p_action='application_decide' then perform gd_private.review_merchant_application(target,decision,label,note);
   elsif p_action='dispute_decide' then perform gd_private.resolve_guest_dispute(target,decision,label,note);
   else perform gd_private.close_privacy_request(target,decision,label,note); end if;
  end if;
 else raise exception 'STUDIO_ACTION_INVALID';
 end if;
 insert into gd_studio_private.audit(actor,action,target) values(actor,p_action,target::text);
 return jsonb_build_object('ok',true);
end $function$;
commit;
