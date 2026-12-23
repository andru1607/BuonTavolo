-- Hosted GoodDiner QA ONLY. No permanent worker credential in the HTTP queue.
-- Apply as one transaction, after exact baseline and isolation preflight.
begin;
do $guard$
begin
 if to_regclass('gd_qa.browser_test_lease') is null then raise exception 'QA_ONLY'; end if;
 if exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid') or exists(select 1 from gd_private.push_devices) or exists(select 1 from gd_private.booking_email_settings where enabled) or exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) then raise exception 'QA_NOT_ISOLATED'; end if;
 if md5(pg_get_functiondef('gd_private.push_worker_authorized(text)'::regprocedure)) is distinct from 'bd2146aba0ac6fc05dddf0757de52d8d' or md5(pg_get_functiondef('gd_private.dispatch_gooddiner_push()'::regprocedure)) is distinct from 'fe5b4be3eab0621bf67895f54abe5f5a' then raise exception 'QA_PUSH_BASELINE_CHANGED';end if;
 if not exists(select 1 from gd_private.push_settings where singleton and public_key is not null and secret_id is not null) then raise exception 'QA_PUSH_KEYS_NOT_READY';end if;
end $guard$;
create table gd_qa.push_dispatch_ticket(singleton boolean primary key check(singleton),token_digest bytea not null,expires_at timestamptz not null,started_at timestamptz);
alter table gd_qa.push_dispatch_ticket enable row level security;
revoke all on gd_qa.push_dispatch_ticket from public,anon,authenticated,service_role;
create or replace function gd_private.push_worker_authorized(p_token text) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(p_token ~ '^[a-f0-9]{64}$' and exists(select 1 from gd_qa.push_dispatch_ticket t where singleton and t.started_at is not null and t.expires_at>now() and t.token_digest=extensions.digest(p_token,'sha256')),false)
$$;
create function public.gooddiner_push_worker_begin_qa(p_token text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_token is null or p_token !~ '^[a-f0-9]{64}$' then return false;end if;
 update gd_qa.push_dispatch_ticket set started_at=clock_timestamp() where singleton and started_at is null and expires_at>clock_timestamp() and token_digest=extensions.digest(p_token,'sha256');
 return found;
end$$;
revoke all on function public.gooddiner_push_worker_begin_qa(text) from public,anon,authenticated,service_role;
grant execute on function public.gooddiner_push_worker_begin_qa(text) to service_role;
create or replace function gd_private.dispatch_gooddiner_push() returns bigint language plpgsql security definer set search_path='' as $$
declare ticket text; rid bigint;
begin
 if to_regclass('gd_qa.browser_test_lease') is null or exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid') or exists(select 1 from gd_private.booking_email_settings where enabled) or exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) then return null;end if;
 if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('gooddiner-qa-push-dispatch',0)) then return null;end if;
 if exists(select 1 from gd_qa.push_dispatch_ticket where singleton and expires_at>clock_timestamp()) then return null;end if;
 ticket:=encode(extensions.gen_random_bytes(32),'hex');
 insert into gd_qa.push_dispatch_ticket(singleton,token_digest,expires_at,started_at) values(true,extensions.digest(ticket,'sha256'),clock_timestamp()+interval '3 minutes',null)
 on conflict(singleton) do update set token_digest=excluded.token_digest,expires_at=excluded.expires_at,started_at=null;
 select net.http_post(url:='https://mjyrzssdsxojbbahaome.supabase.co/functions/v1/gooddiner-push',headers:=jsonb_build_object('Content-Type','application/json','x-gooddiner-worker',ticket),body:='{}'::jsonb,timeout_milliseconds:=45000) into rid;
 return rid;
end$$;
revoke all on function gd_private.dispatch_gooddiner_push(),gd_private.push_worker_authorized(text) from public,anon,authenticated,service_role;
do $post$
begin
 if has_table_privilege('authenticated','gd_qa.push_dispatch_ticket','select') or has_table_privilege('anon','gd_qa.push_dispatch_ticket','select') or has_function_privilege('authenticated','public.gooddiner_push_worker_begin_qa(text)','execute') or has_function_privilege('anon','public.gooddiner_push_worker_begin_qa(text)','execute') or not has_function_privilege('service_role','public.gooddiner_push_worker_begin_qa(text)','execute') then raise exception 'QA_TICKET_ACL';end if;
end $post$;
commit;
select 'QA_PUSH_TICKET_CONFIGURED' outcome;
