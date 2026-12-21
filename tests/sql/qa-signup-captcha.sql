\set ON_ERROR_STOP on
-- Disposable database ONLY. Minimal Auth contracts, no real accounts or data.
create role anon;
create role authenticated;
create role service_role bypassrls;
create role supabase_auth_admin;
create schema gd_private;
create schema auth;
create table auth.users(
  id uuid primary key default gen_random_uuid(),email text,is_anonymous boolean default false,raw_user_meta_data jsonb default '{}'::jsonb
);
grant usage on schema auth to supabase_auth_admin,authenticated;
grant insert,select,update on auth.users to supabase_auth_admin;
create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
create function gd_private.current_user_email_confirmed() returns boolean language sql stable as $$select false$$;
create table public.merchant_applications(applicant_id uuid,status text,reviewed_at timestamptz);
alter table public.merchant_applications enable row level security;
\ir gooddiner_registration_gate.sql
\ir gooddiner_invite_only_beta.sql
\ir gooddiner_customer_signup_merchant_invite.sql
\ir gooddiner_signup_captcha.sql
update gd_private.registration_gate set invite_only_enabled=true,changed_by='qa-fixture',reason='Disposable registration proof integration test';
set role supabase_auth_admin;
insert into auth.users(email,raw_user_meta_data) values('stage@example.test','{"gd_signup_receipt":null,"nickname":"Stage"}');
do $qa$begin
  if not exists(select 1 from auth.users where email='stage@example.test' and not(raw_user_meta_data?'gd_signup_receipt') and raw_user_meta_data->>'nickname'='Stage') then raise exception 'FAIL: staged empty receipt retained'; end if;
end$qa$;
reset role;
update gd_private.signup_captcha_policy set required=true where singleton;
-- Use a real auth-role session identity, not merely SET ROLE as postgres.
set session authorization supabase_auth_admin;
select set_config('gooddiner.test_fixture','enabled',false);
do $qa$begin
  begin
    insert into auth.users(email) values('bypass@example.test');
    raise exception 'FAIL: fixture flag allowed public Auth session bypass';
  exception when sqlstate 'P0001' then
    if sqlerrm<>'GOODDINER_SIGNUP_PROOF_REQUIRED' then raise; end if;
  end;
end$qa$;
reset session authorization;
reset gooddiner.test_fixture;
do $$begin
  if has_function_privilege('anon','public.gd_issue_signup_receipt(text,text)','execute')
    or has_function_privilege('authenticated','public.gd_issue_signup_receipt(text,text)','execute')
    or has_table_privilege('anon','gd_private.signup_captcha_receipts','select')
    or has_table_privilege('authenticated','gd_private.signup_captcha_receipts','insert')
    or has_function_privilege('service_role','gd_private.enforce_signup_captcha()','execute') then
    raise exception 'FAIL: client privilege leak';
  end if;
end$$;
set role supabase_auth_admin;
do $$begin
  begin
    insert into auth.users(email) values('missing@example.test');
    raise exception 'FAIL: direct signup accepted';
  exception when sqlstate 'P0001' then
    if sqlerrm<>'GOODDINER_SIGNUP_PROOF_REQUIRED' then raise; end if;
  end;
  begin
    insert into auth.users(email,raw_user_meta_data) values('forged@example.test',jsonb_build_object('gd_signup_receipt',repeat('f',64)));
    raise exception 'FAIL: forged receipt accepted';
  exception when sqlstate 'P0001' then
    if sqlerrm<>'GOODDINER_SIGNUP_PROOF_INVALID' then raise; end if;
  end;
end$$;
reset role;
set role service_role;
select public.gd_issue_signup_receipt('alice@example.test',repeat('a',64)) as receipt \gset
select set_config('gd.qa.receipt',:'receipt',false);
do $$begin
  begin
    perform public.gd_issue_signup_receipt('alice@example.test',repeat('a',64));
    raise exception 'FAIL: provider challenge replay accepted';
  exception when unique_violation then null; end;
end$$;
reset role;
set role supabase_auth_admin;
do $$begin
  begin
    insert into auth.users(email,raw_user_meta_data) values('wrong@example.test',jsonb_build_object('gd_signup_receipt',current_setting('gd.qa.receipt')));
    raise exception 'FAIL: wrong email accepted';
  exception when sqlstate 'P0001' then
    if sqlerrm<>'GOODDINER_SIGNUP_PROOF_INVALID' then raise; end if;
  end;
end$$;
insert into auth.users(email,raw_user_meta_data) values('Alice@example.test',jsonb_build_object('gd_signup_receipt',current_setting('gd.qa.receipt'),'nickname','Alice'));
do $$begin
  if not exists(select 1 from auth.users where email='Alice@example.test' and raw_user_meta_data->>'nickname'='Alice' and not(raw_user_meta_data?'gd_signup_receipt')) then
    raise exception 'FAIL: proof retained or other metadata lost';
  end if;
  begin
    insert into auth.users(email,raw_user_meta_data) values('alice@example.test',jsonb_build_object('gd_signup_receipt',current_setting('gd.qa.receipt')));
    raise exception 'FAIL: proof replay accepted';
  exception when sqlstate 'P0001' then
    if sqlerrm<>'GOODDINER_SIGNUP_PROOF_INVALID' then raise; end if;
  end;
  -- Existing accounts can update metadata; no creation guard on updates.
  update auth.users set raw_user_meta_data='{"updated":true,"gd_signup_receipt":"fixture","gd_invite":"fixture","gd_invite_purpose":"merchant"}' where email='stage@example.test';
  if not exists(select 1 from auth.users where email='stage@example.test' and raw_user_meta_data='{"updated":true}'::jsonb) then
    raise exception 'FAIL: Auth metadata update retained transient secrets or lost ordinary metadata';
  end if;
end$$;
reset role;
set role service_role;
select public.gd_issue_signup_receipt('expired@example.test',repeat('b',64)) as expired \gset
select set_config('gd.qa.expired',:'expired',false);
reset role;
update gd_private.signup_captcha_receipts set created_at=now()-interval '3 minutes',expires_at=now()-interval '1 minute' where challenge_hash=repeat('b',64);
set role supabase_auth_admin;
do $$begin
  begin
    insert into auth.users(email,raw_user_meta_data) values('expired@example.test',jsonb_build_object('gd_signup_receipt',current_setting('gd.qa.expired')));
    raise exception 'FAIL: expired receipt accepted';
  exception when sqlstate 'P0001' then
    if sqlerrm<>'GOODDINER_SIGNUP_PROOF_INVALID' then raise; end if;
  end;
end$$;
reset role;
select gd_private.create_signup_invite('merchant','qa-fixture',24) as invite \gset
select set_config('gd.qa.invite',:'invite',false);
set role supabase_auth_admin;
do $$begin
  begin
    insert into auth.users(email,raw_user_meta_data) values('merchant@example.test',jsonb_build_object('gd_invite',current_setting('gd.qa.invite'),'gd_invite_purpose','merchant'));
    raise exception 'FAIL: merchant without proof accepted';
  exception when sqlstate 'P0001' then
    if sqlerrm<>'GOODDINER_SIGNUP_PROOF_REQUIRED' then raise; end if;
  end;
end$$;
reset role;
do $$begin
  if exists(select 1 from gd_private.signup_invites where used_at is not null) then raise exception 'FAIL: failed signup consumed invitation'; end if;
end$$;
set role service_role;
select public.gd_issue_signup_receipt('merchant@example.test',repeat('c',64)) as merchant_receipt \gset
select set_config('gd.qa.merchant',:'merchant_receipt',false);
reset role;
set role supabase_auth_admin;
do $$begin
  begin
    insert into auth.users(email,raw_user_meta_data) values('merchant@example.test',jsonb_build_object('gd_invite',repeat('f',32),'gd_invite_purpose','merchant','gd_signup_receipt',current_setting('gd.qa.merchant')));
    raise exception 'FAIL: invalid merchant invite accepted';
  exception when sqlstate 'P0001' then
    if sqlerrm<>'GOODDINER_INVITE_INVALID_OR_USED' then raise; end if;
  end;
end$$;
insert into auth.users(email,raw_user_meta_data) values('merchant@example.test',jsonb_build_object('gd_invite',current_setting('gd.qa.invite'),'gd_invite_purpose','merchant','gd_signup_receipt',current_setting('gd.qa.merchant')));
reset role;
do $$begin
  if not exists(select 1 from gd_private.signup_invites i join auth.users u on u.id=i.used_by where u.email='merchant@example.test' and i.used_at is not null and not(u.raw_user_meta_data?'gd_signup_receipt') and not(u.raw_user_meta_data?'gd_invite')) then raise exception 'FAIL: merchant proof/invite integration'; end if;
end$$;
select 'PASS: signup guard with exact merchant invitation migrations, role grants, staging, missing/forged/wrong-email/expired/replayed proof, provider replay, rollback, metadata stripping and existing account update' as result;
