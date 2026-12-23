-- Activate only the QA booking email outbox, not the delivery scheduler.
-- Existing SMTP test confirmed sender; no real recipient or booking is created.
begin;
set local lock_timeout='3s';
lock table auth.users in share row exclusive mode;
lock table gd_private.booking_email_settings in share row exclusive mode;
lock table gd_private.booking_email_outbox in share row exclusive mode;
do $guard$
begin
 if to_regclass('gd_qa.browser_test_lease') is null or to_regclass('gd_qa.push_dispatch_ticket') is null or exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid') then raise exception 'QA_ONLY';end if;
 if exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) then raise exception 'QA_BROWSER_BUSY';end if;
 if not exists(select 1 from pg_trigger where tgrelid='auth.users'::regclass and tgname='gd_qa_block_external_signup' and tgenabled<>'D') then raise exception 'QA_SIGNUP_GUARD_MISSING';end if;
 if not exists(select 1 from public.gd_qa_smtp_probe where state='accepted') then raise exception 'QA_SMTP_PREVIOUS_PROBE_REQUIRED';end if;
 if not exists(select 1 from gd_private.booking_email_settings where singleton and not enabled) or exists(select 1 from gd_private.booking_email_outbox) then raise exception 'QA_OUTBOX_BASELINE_CHANGED';end if;
 if exists(select 1 from gd_private.bookings where starts_at>now() and status in ('pending','confirmed')) then raise exception 'QA_ACTIVE_BOOKING';end if;
 if md5(pg_get_functiondef('gd_private.dispatch_gooddiner_push()'::regprocedure)) is distinct from '09776d5c21700e1f31d45b43abe1fc21' then raise exception 'QA_PUSH_BASELINE_CHANGED';end if;
 if not gd_private.welcome_active() then raise exception 'QA_WELCOME_NOT_ACTIVE';end if;
 if exists(select 1 from unnest(array['anon','authenticated']) r where has_function_privilege(r,'public.gooddiner_booking_email_claim()','EXECUTE') or has_function_privilege(r,'public.gooddiner_booking_email_ack(uuid,uuid,text)','EXECUTE') or has_function_privilege(r,'public.gooddiner_booking_email_stats()','EXECUTE') or has_table_privilege(r,'gd_private.booking_email_outbox','SELECT')) then raise exception 'QA_MAIL_ACL';end if;
 if not exists(select 1 from cron.job where jobname='gooddiner-qa-push-dispatch' and active) then raise exception 'QA_PUSH_SCHEDULE_MISSING';end if;
end $guard$;
-- Preserve the existing one-use push ticket security. Permit mail only in
-- synthetic QA with the deliberately narrow daily claim limit of one.
do $patch$
declare olddef text; newdef text;
begin
 olddef:=pg_get_functiondef('gd_private.dispatch_gooddiner_push()'::regprocedure);
 newdef:=replace(olddef,'exists(select 1 from gd_private.booking_email_settings where enabled)','exists(select 1 from gd_private.booking_email_settings where enabled and daily_limit<>1)');
 if newdef=olddef or position('mjyrzssdsxojbbahaome.supabase.co' in newdef)=0 then raise exception 'QA_PUSH_PATCH_MISMATCH';end if;
 execute newdef;
end $patch$;
update gd_private.booking_email_settings set enabled=true,enabled_at=clock_timestamp(),daily_limit=1 where singleton;
do $post$
declare stats jsonb;
begin
 execute 'set local role service_role';
 stats:=public.gooddiner_booking_email_stats();
 execute 'reset role';
 if stats->'enabled' is distinct from 'true'::jsonb or stats->'counts' is distinct from '{}'::jsonb then raise exception 'QA_MAIL_ACTIVATION_FAILED';end if;
 if not gd_private.welcome_active() or not exists(select 1 from cron.job where jobname='gooddiner-qa-push-dispatch' and active) or has_function_privilege('authenticated','gd_private.dispatch_gooddiner_push()','execute') then raise exception 'QA_COEXISTENCE_FAILED';end if;
end $post$;
commit;
select 'QA_BOOKING_EMAIL_OUTBOX_ENABLED' outcome,enabled,daily_limit,(select count(*) from gd_private.booking_email_outbox) queued,(select count(*) from cron.job where jobname='gooddiner-qa-push-dispatch' and active) push_schedule_active,gd_private.welcome_active() rewards_active from gd_private.booking_email_settings where singleton;
