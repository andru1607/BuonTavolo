-- Schedule only after successful manual HTTP bootstrap of the ticket-based QA worker.
begin;
do $guard$
begin
 if to_regclass('gd_qa.push_dispatch_ticket') is null or to_regclass('gd_qa.browser_test_lease') is null or exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid') or exists(select 1 from gd_private.push_devices) or exists(select 1 from gd_private.booking_email_settings where enabled) then raise exception 'QA_ONLY';end if;
 if not exists(select 1 from gd_private.push_settings where singleton and public_key is not null and secret_id is not null and worker_last_at>now()-interval '5 minutes') or not exists(select 1 from gd_qa.push_dispatch_ticket where singleton and started_at is not null) then raise exception 'QA_WORKER_NOT_VERIFIED';end if;
end $guard$;
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('gooddiner-qa-push-dispatch','*/5 * * * *','select gd_private.dispatch_gooddiner_push();') as job_id;
commit;
select jobid,jobname,schedule,active from cron.job where jobname='gooddiner-qa-push-dispatch';
