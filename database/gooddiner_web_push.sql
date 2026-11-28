create extension if not exists pg_net;
-- Web Push, GoodDiner only. No secret value committed.
create table gd_private.push_devices (
 id uuid primary key default gen_random_uuid(),user_id uuid not null references public.profiles(id) on delete cascade,
 endpoint text not null unique check(char_length(endpoint)<=2048),p256dh text not null,auth_key text not null,
 enrolled_at timestamptz not null default clock_timestamp(),last_seen_at timestamptz not null default clock_timestamp(),
 lease_until timestamptz,lease_id uuid,test_requested_at timestamptz,last_test_at timestamptz,last_sent_at timestamptz,
 failures int not null default 0,next_attempt_at timestamptz not null default now()
);
alter table gd_private.push_devices enable row level security;
revoke all on gd_private.push_devices from public,anon,authenticated;
create table gd_private.push_delivery_receipts(device_id uuid not null references gd_private.push_devices(id) on delete cascade,event_key text not null,delivered_at timestamptz not null default clock_timestamp(),primary key(device_id,event_key));
alter table gd_private.push_delivery_receipts enable row level security;
revoke all on gd_private.push_delivery_receipts from public,anon,authenticated;
create table gd_private.push_settings(singleton boolean primary key default true check(singleton),public_key text,secret_id uuid,worker_last_at timestamptz);
insert into gd_private.push_settings(singleton) values(true);
alter table gd_private.push_settings enable row level security;
revoke all on gd_private.push_settings from public,anon,authenticated;
do $$ begin if not exists(select 1 from vault.secrets where name='gooddiner_push_dispatch') then perform vault.create_secret(replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-',''),'gooddiner_push_dispatch','GoodDiner Web Push scheduler authorization');end if;end $$;
create function gd_private.push_endpoint_allowed(p text) returns boolean language sql immutable set search_path='' as $$
 select coalesce(char_length(p)<=2048 and p ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com)/[A-Za-z0-9_./%+?=&:~-]+$',false)
$$;
revoke all on function gd_private.push_endpoint_allowed(text) from public,anon,authenticated;
create function public.gooddiner_push_device(p_action text default 'status',p_subscription jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); ep text:=p_subscription->>'endpoint'; k text:=p_subscription->'keys'->>'p256dh'; a text:=p_subscription->'keys'->>'auth'; d gd_private.push_devices%rowtype; cfg gd_private.push_settings%rowtype;
begin
 if uid is null or not exists(select 1 from public.profiles where id=uid) then raise exception 'LOGIN_RICHIESTO';end if;
 select * into cfg from gd_private.push_settings where singleton;
 if p_action='subscribe' then
  if not gd_private.current_user_email_confirmed() then raise exception 'EMAIL_DA_CONFERMARE';end if;
  if cfg.public_key is null or cfg.worker_last_at<now()-interval '15 minutes' then raise exception 'PUSH_NON_PRONTE';end if;
  if not gd_private.push_endpoint_allowed(ep) or coalesce(k,'') !~ '^B[A-Za-z0-9_-]{86}$' or coalesce(a,'') !~ '^[A-Za-z0-9_-]{22}$' then raise exception 'SOTTOSCRIZIONE_NON_VALIDA';end if;
  perform 1 from public.profiles where id=uid for update;
  if exists(select 1 from gd_private.push_devices where endpoint=ep and user_id<>uid) then raise exception 'DISPOSITIVO_ALTRO_ACCOUNT';end if;
  if (select count(*) from gd_private.push_devices where user_id=uid)>=5 and not exists(select 1 from gd_private.push_devices where endpoint=ep and user_id=uid) then raise exception 'LIMITE_DISPOSITIVI';end if;
  insert into gd_private.push_devices(user_id,endpoint,p256dh,auth_key) values(uid,ep,k,a)
  on conflict(endpoint) do update set last_seen_at=clock_timestamp(),p256dh=excluded.p256dh,auth_key=excluded.auth_key,failures=0,next_attempt_at=now() where gd_private.push_devices.user_id=uid;
  if not found then raise exception 'DISPOSITIVO_ALTRO_ACCOUNT';end if;
 elsif p_action='unsubscribe' then delete from gd_private.push_devices where user_id=uid and endpoint=ep;
 elsif p_action='unsubscribe_all' then delete from gd_private.push_devices where user_id=uid;
 elsif p_action='test' then
  update gd_private.push_devices set test_requested_at=clock_timestamp() where user_id=uid and endpoint=ep and (test_requested_at is null or test_requested_at<now()-interval '5 minutes') and (last_test_at is null or last_test_at<now()-interval '5 minutes');
  if not found then raise exception 'TEST_NON_DISPONIBILE';end if;
 elsif p_action='status' then
  update gd_private.push_devices set last_seen_at=clock_timestamp() where user_id=uid and endpoint=ep and last_seen_at<now()-interval '1 day';
 else raise exception 'AZIONE_NON_VALIDA';end if;
 select * into d from gd_private.push_devices where user_id=uid and endpoint=ep;
 return jsonb_build_object('ready',cfg.public_key is not null and coalesce(cfg.worker_last_at>now()-interval '15 minutes',false),'public_key',cfg.public_key,'subscribed',d.id is not null,'test_pending',d.test_requested_at is not null,'last_sent_at',d.last_sent_at,'devices',(select count(*) from gd_private.push_devices where user_id=uid));
end $$;
revoke all on function public.gooddiner_push_device(text,jsonb) from public,anon,authenticated;
grant execute on function public.gooddiner_push_device(text,jsonb) to authenticated;
-- Worker-only RPCs require service_role AND scheduler secret. No endpoint data returned to ordinary users.
create function gd_private.push_worker_authorized(p_token text) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(length(p_token)=64 and p_token=(select decrypted_secret from vault.decrypted_secrets where name='gooddiner_push_dispatch' limit 1),false)
$$;
revoke all on function gd_private.push_worker_authorized(text) from public,anon,authenticated;
create function public.gooddiner_push_worker_config(p_token text,p_public text default null,p_keys jsonb default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare c gd_private.push_settings%rowtype; sid uuid;
begin
 if not gd_private.push_worker_authorized(p_token) then raise exception 'PUSH_WORKER_FORBIDDEN';end if;
 select * into c from gd_private.push_settings where singleton for update;
 if c.secret_id is null and p_public is not null then
  if p_public !~ '^B[A-Za-z0-9_-]{86}$' or jsonb_typeof(p_keys) is distinct from 'object' then raise exception 'PUSH_KEYS_INVALID';end if;
  sid:=vault.create_secret(p_keys::text,'gooddiner_push_vapid','GoodDiner private VAPID key pair');
  update gd_private.push_settings set public_key=p_public,secret_id=sid where singleton;
  select * into c from gd_private.push_settings where singleton;
 end if;
 return jsonb_build_object('public_key',c.public_key,'keys',(select decrypted_secret::jsonb from vault.decrypted_secrets where id=c.secret_id));
end $$;
revoke all on function public.gooddiner_push_worker_config(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gooddiner_push_worker_config(text,text,jsonb) to service_role;
create function gd_private.push_due_events(p_uid uuid,p_enrolled timestamptz)
returns table(event_key text,event_at timestamptz) language sql stable security definer set search_path='' as $$
 select k,a from (
 select f.event_key as k,f.event_at as a from gd_private.activity_notification_feed(p_uid) f where not exists(select 1 from gd_private.activity_notification_reads r where r.user_id=p_uid and r.event_key=f.event_key)
 union all select 'booking:'||n.id::text,n.created_at from gd_private.booking_notifications n where n.recipient_id=p_uid and n.read_at is null
 union all select 'reminder:'||b.id::text||':'||extract(epoch from b.starts_at)::text,b.starts_at-interval '2 hours' from gd_private.bookings b where b.status='confirmed' and b.starts_at>now() and b.starts_at<=now()+interval '2 hours' and (b.customer_id=p_uid or exists(select 1 from public.restaurants r where r.id=b.restaurant_id and r.owner_id=p_uid and r.suspended_at is null))
 ) q where a>=p_enrolled and a>=now()-interval '24 hours' and a<=now()
$$;
revoke all on function gd_private.push_due_events(uuid,timestamptz) from public,anon,authenticated;
create function public.gooddiner_push_worker_claim(p_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare d gd_private.push_devices%rowtype; keys jsonb; lease uuid; result jsonb:='[]'::jsonb;
begin
 if not gd_private.push_worker_authorized(p_token) then raise exception 'PUSH_WORKER_FORBIDDEN';end if;
 update gd_private.push_settings set worker_last_at=clock_timestamp() where singleton;
 for d in select * from gd_private.push_devices p where p.last_seen_at>now()-interval '90 days' and p.next_attempt_at<=now() and (p.lease_until is null or p.lease_until<now())
 and (p.test_requested_at is not null or exists(select 1 from gd_private.push_due_events(p.user_id,p.enrolled_at) e where not exists(select 1 from gd_private.push_delivery_receipts r where r.device_id=p.id and r.event_key=e.event_key)))
 order by p.next_attempt_at,p.id limit 20 for update skip locked loop
  select coalesce(jsonb_agg(q.event_key),'[]'::jsonb) into keys from (select e.event_key from gd_private.push_due_events(d.user_id,d.enrolled_at) e where not exists(select 1 from gd_private.push_delivery_receipts r where r.device_id=d.id and r.event_key=e.event_key) order by e.event_at limit 100) q;
  if d.test_requested_at is not null then keys:=keys||jsonb_build_array('test:'||extract(epoch from d.test_requested_at)::text);end if;
  if jsonb_array_length(keys)=0 then continue;end if;
  lease:=gen_random_uuid();
  update gd_private.push_devices set lease_id=lease,lease_until=now()+interval '3 minutes' where id=d.id;
  result:=result||jsonb_build_array(jsonb_build_object('id',d.id,'lease',lease,'endpoint',d.endpoint,'p256dh',d.p256dh,'auth',d.auth_key,'keys',keys));
 end loop;
 return result;
end $$;
revoke all on function public.gooddiner_push_worker_claim(text) from public,anon,authenticated;
grant execute on function public.gooddiner_push_worker_claim(text) to service_role;
create function public.gooddiner_push_worker_ack(p_token text,p_id uuid,p_lease uuid,p_keys jsonb,p_result text) returns boolean language plpgsql security definer set search_path='' as $$
declare d gd_private.push_devices%rowtype;
begin
 if not gd_private.push_worker_authorized(p_token) then raise exception 'PUSH_WORKER_FORBIDDEN';end if;
 select * into d from gd_private.push_devices where id=p_id and lease_id=p_lease for update;
 if not found then return false;end if;
 if p_result='gone' then delete from gd_private.push_devices where id=p_id;
 elsif p_result='sent' then
  insert into gd_private.push_delivery_receipts(device_id,event_key) select d.id,x from jsonb_array_elements_text(p_keys) x on conflict do nothing;
  update gd_private.push_devices set lease_id=null,lease_until=null,failures=0,next_attempt_at=now(),last_sent_at=clock_timestamp(),last_test_at=case when p_keys ? ('test:'||extract(epoch from d.test_requested_at)::text) then clock_timestamp() else last_test_at end,test_requested_at=case when p_keys ? ('test:'||extract(epoch from d.test_requested_at)::text) then null else test_requested_at end where id=p_id;
 elsif p_result='retry' then
  update gd_private.push_devices set lease_id=null,lease_until=null,failures=failures+1,next_attempt_at=now()+make_interval(mins=>least(60,2*(failures+1))) where id=p_id;
 else raise exception 'PUSH_RESULT_INVALID';end if;return true;
end $$;
revoke all on function public.gooddiner_push_worker_ack(text,uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.gooddiner_push_worker_ack(text,uuid,uuid,jsonb,text) to service_role;
create function gd_private.dispatch_gooddiner_push() returns bigint language sql security definer set search_path='' as $$
 select net.http_post(url:='https://ixczkhmvbjszgmlqznlk.supabase.co/functions/v1/gooddiner-push',headers:=jsonb_build_object('Content-Type','application/json','x-gooddiner-worker',(select decrypted_secret from vault.decrypted_secrets where name='gooddiner_push_dispatch' limit 1)),body:='{}'::jsonb,timeout_milliseconds:=45000)
$$;
revoke all on function gd_private.dispatch_gooddiner_push() from public,anon,authenticated;
select cron.schedule('gooddiner-push-dispatch','*/2 * * * *','select gd_private.dispatch_gooddiner_push();');
select cron.schedule('gooddiner-push-cleanup','21 3 * * *','delete from gd_private.push_delivery_receipts where delivered_at<now()-interval ''2 days''; delete from gd_private.push_devices where last_seen_at<now()-interval ''90 days'';');
