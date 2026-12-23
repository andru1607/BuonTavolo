-- QA only, one invocation, no cron. Returns request id only.
do $guard$
begin
 if to_regclass('gd_qa.browser_test_lease') is null then raise exception 'QA_ONLY';end if;
 if exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) or exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid') or exists(select 1 from gd_private.push_devices) or exists(select 1 from gd_private.booking_email_settings where enabled) then raise exception 'QA_NOT_ISOLATED';end if;
 if (select count(*) from vault.secrets where name='gooddiner_push_dispatch')<>1 then raise exception 'QA_PUSH_SECRET_MISSING';end if;
end $guard$;
select net.http_post(url:='https://mjyrzssdsxojbbahaome.supabase.co/functions/v1/gooddiner-push',headers:=jsonb_build_object('Content-Type','application/json','x-gooddiner-worker',(select decrypted_secret from vault.decrypted_secrets where name='gooddiner_push_dispatch')),body:='{}'::jsonb,timeout_milliseconds:=45000) as request_id;
