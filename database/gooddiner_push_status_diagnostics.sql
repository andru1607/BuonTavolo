-- Applied migration push_status_diagnostics. Existing authorization and grants unchanged.
CREATE OR REPLACE FUNCTION public.gooddiner_push_device(p_action text DEFAULT 'status'::text, p_subscription jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if not exists(select 1 from gd_private.push_devices where user_id=uid and endpoint=ep) then raise exception 'DISPOSITIVO_NON_REGISTRATO';end if;
  update gd_private.push_devices set test_requested_at=clock_timestamp() where user_id=uid and endpoint=ep and (test_requested_at is null or test_requested_at<now()-interval '5 minutes') and (last_test_at is null or last_test_at<now()-interval '5 minutes');
  if not found then raise exception 'TEST_NON_DISPONIBILE';end if;
 elsif p_action='status' then
  update gd_private.push_devices set last_seen_at=clock_timestamp() where user_id=uid and endpoint=ep and last_seen_at<now()-interval '1 day';
 else raise exception 'AZIONE_NON_VALIDA';end if;
 select * into d from gd_private.push_devices where user_id=uid and endpoint=ep;
 return jsonb_build_object('ready',cfg.public_key is not null and coalesce(cfg.worker_last_at>now()-interval '15 minutes',false),'public_key',cfg.public_key,'subscribed',d.id is not null,'test_pending',d.test_requested_at is not null,'last_sent_at',d.last_sent_at,'last_test_at',d.last_test_at,'failures',coalesce(d.failures,0),'next_attempt_at',case when d.test_requested_at is not null then d.next_attempt_at else null end,'devices',(select count(*) from gd_private.push_devices where user_id=uid));
end $function$
;
