-- Candidate only. Staged OFF; preserve the existing merchant invitation gate.
begin;
create table gd_private.signup_captcha_policy (
  singleton boolean primary key default true check(singleton),
  required boolean not null default false
);
insert into gd_private.signup_captcha_policy(singleton,required) values(true,false);
alter table gd_private.signup_captcha_policy enable row level security;
revoke all on gd_private.signup_captcha_policy from public,anon,authenticated,service_role,supabase_auth_admin;
create table gd_private.signup_captcha_receipts (
  proof_hash text primary key check(proof_hash ~ '^[a-f0-9]{64}$'),
  challenge_hash text not null unique check(challenge_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  check(expires_at > created_at)
);
create index signup_captcha_receipts_created on gd_private.signup_captcha_receipts(created_at);
alter table gd_private.signup_captcha_receipts enable row level security;
revoke all on gd_private.signup_captcha_receipts from public,anon,authenticated,service_role,supabase_auth_admin;
grant usage on schema gd_private to service_role;
grant select,insert,delete on gd_private.signup_captcha_receipts to service_role;

-- Only the trusted Edge Function may issue a receipt after Siteverify.
create function public.gd_issue_signup_receipt(p_email text,p_challenge_hash text)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  receipt text := replace(pg_catalog.gen_random_uuid()::text,'-','')||
                  replace(pg_catalog.gen_random_uuid()::text,'-','');
  normalized text := lower(btrim(p_email));
begin
  if current_user <> 'service_role' then raise exception 'SIGNUP_PROOF_FORBIDDEN'; end if;
  if normalized is null or length(normalized) not between 5 and 254
     or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     or p_challenge_hash is null or p_challenge_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'SIGNUP_PROOF_INVALID';
  end if;
  -- Retain challenge digests longer than the provider's 5-minute lifetime.
  delete from gd_private.signup_captcha_receipts where created_at < now()-interval '10 minutes';
  insert into gd_private.signup_captcha_receipts(proof_hash,challenge_hash,expires_at)
  values(encode(pg_catalog.sha256(pg_catalog.convert_to(receipt||':'||normalized,'UTF8')),'hex'),
         p_challenge_hash,now()+interval '2 minutes');
  return receipt;
end;
$$;
revoke all on function public.gd_issue_signup_receipt(text,text) from public,anon,authenticated,supabase_auth_admin;
grant execute on function public.gd_issue_signup_receipt(text,text) to service_role;

create function gd_private.enforce_signup_captcha()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  must_verify boolean;
  receipt text := coalesce(new.raw_user_meta_data->>'gd_signup_receipt','');
begin
  select required into must_verify from gd_private.signup_captcha_policy where singleton=true;
  if session_user='postgres' and current_setting('gooddiner.test_fixture',true)='enabled' then
    new.raw_user_meta_data := coalesce(new.raw_user_meta_data,'{}'::jsonb)-'gd_signup_receipt';
    return new;
  end if;
  -- Stage with old clients allowed, but verify every supplied receipt.
  if must_verify is false and receipt='' then return new; end if;
  if new.email is null or btrim(new.email)='' or coalesce(new.is_anonymous,false)
     or receipt !~ '^[a-f0-9]{64}$' then
    raise exception 'GOODDINER_SIGNUP_PROOF_REQUIRED' using errcode='P0001';
  end if;
  update gd_private.signup_captcha_receipts set consumed_at=now()
    where proof_hash=encode(pg_catalog.sha256(pg_catalog.convert_to(receipt||':'||lower(btrim(new.email)),'UTF8')),'hex')
      and consumed_at is null and expires_at>now();
  if not found then raise exception 'GOODDINER_SIGNUP_PROOF_INVALID' using errcode='P0001'; end if;
  new.raw_user_meta_data := coalesce(new.raw_user_meta_data,'{}'::jsonb)-'gd_signup_receipt';
  return new;
end;
$$;
revoke all on function gd_private.enforce_signup_captcha() from public,anon,authenticated,service_role;
grant execute on function gd_private.enforce_signup_captcha() to supabase_auth_admin;
create trigger gd_auth_signup_captcha before insert on auth.users
for each row execute function gd_private.enforce_signup_captcha();
commit;
