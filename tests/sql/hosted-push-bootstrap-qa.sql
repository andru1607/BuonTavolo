-- GoodDiner QA only: prepare one manual push bootstrap, no cron jobs.
-- Never run in production. Does not read or return a secret value.
begin;
do $guard$
begin
 if to_regclass('gd_qa.browser_test_lease') is null then raise exception 'QA_ONLY'; end if;
 if exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) then raise exception 'QA_BROWSER_BUSY';end if;
 if exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid') or exists(select 1 from gd_private.push_devices) or exists(select 1 from gd_private.booking_email_settings where enabled) then raise exception 'QA_NOT_ISOLATED'; end if;
 if exists(select 1 from vault.secrets where name in ('gooddiner_push_dispatch','gooddiner_push_vapid')) or exists(select 1 from gd_private.push_settings where public_key is not null or secret_id is not null) then raise exception 'QA_PUSH_ALREADY_CONFIGURED';end if;
end $guard$;
create extension if not exists pg_net with schema extensions;
do $secret$
begin
 perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'gooddiner_push_dispatch','GoodDiner QA worker only');
end $secret$;
commit;
select 'QA_PUSH_BOOTSTRAP_PREPARED' as outcome;
