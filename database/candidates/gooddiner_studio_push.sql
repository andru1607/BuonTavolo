-- Candidate only. Do not apply to production or enable until physical QA passes.
-- No changes to consumer push devices, scheduler, keys or policies.
create table gd_studio_private.studio_push_control (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 worker_last_at timestamptz
);
insert into gd_studio_private.studio_push_control(singleton) values(true);
create table gd_studio_private.studio_push_devices (
 id uuid primary key default gen_random_uuid(),
 operator_id uuid not null references gd_studio_private.operators(user_id) on delete cascade,
 session_id uuid not null references auth.sessions(id) on delete cascade,
 endpoint text not null unique check(char_length(endpoint)<=2048),
 p256dh text not null, auth_key text not null,
 events text[] not null default array['lead','application']::text[],
 enrolled_at timestamptz not null default clock_timestamp(),
 last_seen_at timestamptz not null default clock_timestamp(),
 next_attempt_at timestamptz not null default now(),
 lease_id uuid, lease_until timestamptz, leased_keys jsonb not null default '[]'::jsonb,
 failures integer not null default 0,
 test_requested_at timestamptz, last_test_at timestamptz, last_sent_at timestamptz,
 check(cardinality(events) between 1 and 6 and events <@ array['lead','application','privacy','dispute','customer','invite_used']::text[])
);
create index studio_push_devices_due on gd_studio_private.studio_push_devices(next_attempt_at);
create table gd_studio_private.studio_push_receipts (
 device_id uuid not null references gd_studio_private.studio_push_devices(id) on delete cascade,
 event_key text not null, sent_at timestamptz not null default now(),
 primary key(device_id,event_key)
);
alter table gd_studio_private.studio_push_control enable row level security;
alter table gd_studio_private.studio_push_devices enable row level security;
alter table gd_studio_private.studio_push_receipts enable row level security;
revoke all on gd_studio_private.studio_push_control,gd_studio_private.studio_push_devices,gd_studio_private.studio_push_receipts from public,anon,authenticated,service_role;

create function gd_studio_private.studio_push_session_valid(p_uid uuid,p_session uuid)
returns boolean language sql stable set search_path='' as $$
 select p_uid is not null and p_session is not null and exists(
 select 1 from gd_studio_private.operators o join auth.users u on u.id=o.user_id
 join auth.sessions s on s.user_id=o.user_id and s.id=p_session
 where o.user_id=p_uid and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
 and (u.banned_until is null or u.banned_until<=now()) and (s.not_after is null or s.not_after>now()))
$$;
revoke all on function gd_studio_private.studio_push_session_valid(uuid,uuid) from public,anon,authenticated,service_role;

create function gd_studio_private.studio_push_run(p_action text,p_subscription jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); sid_text text:=auth.jwt()->>'session_id'; sid uuid;
 ep text:=p_subscription->>'endpoint'; k text:=p_subscription->'keys'->>'p256dh'; a text:=p_subscription->'keys'->>'auth'; prefs text[];
 ready boolean; public_key text; d gd_studio_private.studio_push_devices%rowtype;
begin
 if coalesce(sid_text,'') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then raise exception 'STUDIO_ACCESS_DENIED' using errcode='42501';end if;
 sid:=sid_text::uuid;
 if not gd_studio_private.studio_push_session_valid(uid,sid) then raise exception 'STUDIO_ACCESS_DENIED' using errcode='42501';end if;
 select c.enabled and coalesce(c.worker_last_at>now()-interval '15 minutes',false) and p.public_key is not null and p.secret_id is not null,p.public_key
 into ready,public_key from gd_studio_private.studio_push_control c cross join gd_private.push_settings p where c.singleton and p.singleton;
 if p_action='subscribe' then
  if not coalesce(ready,false) then raise exception 'STUDIO_PUSH_NON_PRONTE';end if;
  if not coalesce(gd_private.push_endpoint_allowed(ep),false) or coalesce(k,'') !~ '^B[A-Za-z0-9_-]{86}$' or coalesce(a,'') !~ '^[A-Za-z0-9_-]{22}$' then raise exception 'SOTTOSCRIZIONE_NON_VALIDA';end if;
  if jsonb_typeof(p_subscription->'events') is distinct from 'array' then raise exception 'PREFERENZE_NON_VALIDE';end if;
  if jsonb_array_length(p_subscription->'events') not between 1 and 6 then raise exception 'PREFERENZE_NON_VALIDE';end if;
  select array_agg(distinct v order by v) into prefs from jsonb_array_elements_text(p_subscription->'events') v;
  if prefs is null or array_position(prefs,null) is not null or not(prefs <@ array['lead','application','privacy','dispute','customer','invite_used']::text[]) then raise exception 'PREFERENZE_NON_VALIDE';end if;
  perform 1 from gd_studio_private.operators where user_id=uid for update;
  if exists(select 1 from gd_private.push_devices where endpoint=ep) or exists(select 1 from gd_studio_private.studio_push_devices where endpoint=ep and operator_id<>uid) then raise exception 'DISPOSITIVO_ALTRO_ACCOUNT';end if;
  if (select count(*) from gd_studio_private.studio_push_devices where operator_id=uid)>=5 and not exists(select 1 from gd_studio_private.studio_push_devices where endpoint=ep and operator_id=uid) then raise exception 'LIMITE_DISPOSITIVI';end if;
  insert into gd_studio_private.studio_push_devices(operator_id,session_id,endpoint,p256dh,auth_key,events) values(uid,sid,ep,k,a,prefs)
  on conflict(endpoint) do update set session_id=excluded.session_id,p256dh=excluded.p256dh,auth_key=excluded.auth_key,events=excluded.events,
   enrolled_at=case when gd_studio_private.studio_push_devices.session_id<>excluded.session_id then clock_timestamp() else gd_studio_private.studio_push_devices.enrolled_at end,
   last_seen_at=clock_timestamp(),lease_id=null,lease_until=null,leased_keys='[]'::jsonb,failures=0,next_attempt_at=now()
  where gd_studio_private.studio_push_devices.operator_id=uid;
  if not found then raise exception 'DISPOSITIVO_ALTRO_ACCOUNT';end if;
 elsif p_action='unsubscribe' then
  delete from gd_studio_private.studio_push_devices where operator_id=uid and endpoint=ep;
 elsif p_action='test' then
  if not coalesce(ready,false) then raise exception 'STUDIO_PUSH_NON_PRONTE';end if;
  update gd_studio_private.studio_push_devices set test_requested_at=clock_timestamp()
  where operator_id=uid and session_id=sid and endpoint=ep and (test_requested_at is null or test_requested_at<now()-interval '5 minutes') and (last_test_at is null or last_test_at<now()-interval '5 minutes');
  if not found then raise exception 'TEST_NON_DISPONIBILE';end if;
 elsif p_action='status' then
  update gd_studio_private.studio_push_devices set last_seen_at=clock_timestamp() where operator_id=uid and session_id=sid and endpoint=ep and last_seen_at<now()-interval '1 day';
 else raise exception 'AZIONE_NON_VALIDA';end if;
 select * into d from gd_studio_private.studio_push_devices where operator_id=uid and session_id=sid and endpoint=ep;
 return jsonb_build_object('ready',coalesce(ready,false),'public_key',public_key,'subscribed',d.id is not null,'events',coalesce(d.events,array['lead','application']::text[]),'test_pending',d.test_requested_at is not null,'last_test_at',d.last_test_at,'last_sent_at',d.last_sent_at,'failures',coalesce(d.failures,0));
end $$;
revoke all on function gd_studio_private.studio_push_run(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function gd_studio_private.studio_push_run(text,jsonb) to authenticated;
create function public.gooddiner_studio_push(p_action text,p_subscription jsonb default '{}'::jsonb)
returns jsonb language sql set search_path='' as $$select gd_studio_private.studio_push_run(p_action,p_subscription)$$;
revoke all on function public.gooddiner_studio_push(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.gooddiner_studio_push(text,jsonb) to authenticated;

-- Events contain opaque identifiers only. No names, email addresses or messages
-- are given to the delivery worker or included in the OS notification.
create function gd_studio_private.studio_push_due(p_enrolled timestamptz,p_events text[])
returns table(event_key text,event_at timestamptz) language sql stable set search_path='' as $$
 select 'lead:'||id::text,created_at from public.business_pilot_leads where 'lead'=any(p_events) and status='new' and created_at>=greatest(p_enrolled,now()-interval '7 days')
 union all select 'application:'||id::text,created_at from public.merchant_applications where 'application'=any(p_events) and status='pending' and created_at>=greatest(p_enrolled,now()-interval '7 days')
 union all select 'privacy:'||id::text,created_at from public.privacy_requests where 'privacy'=any(p_events) and status in ('received','in_review') and created_at>=greatest(p_enrolled,now()-interval '7 days')
 union all select 'dispute:'||id::text,created_at from public.disputes where 'dispute'=any(p_events) and status='pending' and created_at>=greatest(p_enrolled,now()-interval '7 days')
 union all select 'customer:'||id::text,created_at from public.profiles where 'customer'=any(p_events) and role='customer' and created_at>=greatest(p_enrolled,now()-interval '7 days')
 union all select 'invite_used:'||id::text,used_at from gd_private.signup_invites where 'invite_used'=any(p_events) and purpose='merchant' and used_at>=greatest(p_enrolled,now()-interval '7 days')
$$;
revoke all on function gd_studio_private.studio_push_due(timestamptz,text[]) from public,anon,authenticated,service_role;

-- Inner functions remain inaccessible to network roles. Only the authenticated
-- worker wrappers invoke them; local QA can exercise them as DB owner.
create function gd_studio_private.studio_push_claim_inner()
returns jsonb language plpgsql set search_path='' as $$
declare d gd_studio_private.studio_push_devices%rowtype; keys jsonb; lease uuid; result jsonb:='[]'::jsonb; enabled boolean;
begin
 update gd_studio_private.studio_push_control set worker_last_at=clock_timestamp() where singleton returning studio_push_control.enabled into enabled;
 if not coalesce(enabled,false) then return result;end if;
 delete from gd_studio_private.studio_push_receipts where sent_at<now()-interval '10 days';
 for d in select * from gd_studio_private.studio_push_devices p
 where p.last_seen_at>now()-interval '90 days' and p.next_attempt_at<=now() and (p.lease_until is null or p.lease_until<now())
 and gd_studio_private.studio_push_session_valid(p.operator_id,p.session_id)
 and (p.test_requested_at is not null or exists(select 1 from gd_studio_private.studio_push_due(p.enrolled_at,p.events) e where not exists(select 1 from gd_studio_private.studio_push_receipts r where r.device_id=p.id and r.event_key=e.event_key)))
 order by p.next_attempt_at,p.id limit 20 for update skip locked loop
  select coalesce(jsonb_agg(q.event_key),'[]'::jsonb) into keys from (select e.event_key from gd_studio_private.studio_push_due(d.enrolled_at,d.events) e where not exists(select 1 from gd_studio_private.studio_push_receipts r where r.device_id=d.id and r.event_key=e.event_key) order by e.event_at limit 100) q;
  if d.test_requested_at is not null then keys:=keys||jsonb_build_array('test:'||extract(epoch from d.test_requested_at)::text);end if;
  if jsonb_array_length(keys)=0 then continue;end if;
  lease:=gen_random_uuid();
  update gd_studio_private.studio_push_devices set lease_id=lease,lease_until=now()+interval '3 minutes',leased_keys=keys where id=d.id;
  result:=result||jsonb_build_array(jsonb_build_object('id',d.id,'lease',lease,'endpoint',d.endpoint,'p256dh',d.p256dh,'auth',d.auth_key,'test',exists(select 1 from jsonb_array_elements_text(keys) v where v like 'test:%')));
 end loop;
 return result;
end $$;
revoke all on function gd_studio_private.studio_push_claim_inner() from public,anon,authenticated,service_role;
create function gd_studio_private.studio_push_ack_inner(p_id uuid,p_lease uuid,p_result text)
returns boolean language plpgsql set search_path='' as $$
declare d gd_studio_private.studio_push_devices%rowtype;
begin
 if p_result not in ('sent','retry','gone') or p_result is null then raise exception 'PUSH_RESULT_INVALID';end if;
 select * into d from gd_studio_private.studio_push_devices where id=p_id and lease_id=p_lease for update;
 if not found then return false;end if;
 if p_result='gone' then delete from gd_studio_private.studio_push_devices where id=p_id;
 elsif p_result='sent' then
  insert into gd_studio_private.studio_push_receipts(device_id,event_key) select d.id,x from jsonb_array_elements_text(d.leased_keys) x on conflict do nothing;
  update gd_studio_private.studio_push_devices set lease_id=null,lease_until=null,leased_keys='[]'::jsonb,failures=0,next_attempt_at=now(),last_sent_at=clock_timestamp(),last_test_at=case when d.leased_keys ? ('test:'||extract(epoch from d.test_requested_at)::text) then clock_timestamp() else last_test_at end,test_requested_at=case when d.leased_keys ? ('test:'||extract(epoch from d.test_requested_at)::text) then null else test_requested_at end where id=p_id;
 else update gd_studio_private.studio_push_devices set lease_id=null,lease_until=null,leased_keys='[]'::jsonb,failures=failures+1,next_attempt_at=now()+make_interval(mins=>least(60,2*(failures+1))) where id=p_id;
 end if;return true;
end $$;
revoke all on function gd_studio_private.studio_push_ack_inner(uuid,uuid,text) from public,anon,authenticated,service_role;
create function gd_studio_private.studio_push_claim(p_token text) returns jsonb language plpgsql security definer set search_path='' as $$
begin if not coalesce(gd_private.push_worker_authorized(p_token),false) then raise exception 'PUSH_WORKER_FORBIDDEN' using errcode='42501';end if;return gd_studio_private.studio_push_claim_inner();end $$;
create function gd_studio_private.studio_push_ack(p_token text,p_id uuid,p_lease uuid,p_result text) returns boolean language plpgsql security definer set search_path='' as $$
begin if not coalesce(gd_private.push_worker_authorized(p_token),false) then raise exception 'PUSH_WORKER_FORBIDDEN' using errcode='42501';end if;return gd_studio_private.studio_push_ack_inner(p_id,p_lease,p_result);end $$;
revoke all on function gd_studio_private.studio_push_claim(text),gd_studio_private.studio_push_ack(text,uuid,uuid,text) from public,anon,authenticated,service_role;
grant usage on schema gd_studio_private to service_role;
grant execute on function gd_studio_private.studio_push_claim(text),gd_studio_private.studio_push_ack(text,uuid,uuid,text) to service_role;
create function public.gooddiner_studio_push_claim(p_token text) returns jsonb language sql set search_path='' as $$select gd_studio_private.studio_push_claim(p_token)$$;
create function public.gooddiner_studio_push_ack(p_token text,p_id uuid,p_lease uuid,p_result text) returns boolean language sql set search_path='' as $$select gd_studio_private.studio_push_ack(p_token,p_id,p_lease,p_result)$$;
revoke all on function public.gooddiner_studio_push_claim(text),public.gooddiner_studio_push_ack(text,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.gooddiner_studio_push_claim(text),public.gooddiner_studio_push_ack(text,uuid,uuid,text) to service_role;
