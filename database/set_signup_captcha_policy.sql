-- Operator-only, reversible signup proof policy change.
-- DO NOT execute without release/incident authorization. No default target.
-- In the same privileged session set gooddiner.expected_signup_policy to
-- 'staged' or 'required' and gooddiner.target_signup_policy to the other.
-- Set gooddiner.signup_policy_change_reason to an incident/release reference
-- (no personal data or secrets). Does not change global Auth CAPTCHA.
begin;
set local lock_timeout='5s';
set local statement_timeout='15s';
do $change$
declare
 expected text := current_setting('gooddiner.expected_signup_policy',true);
 target text := current_setting('gooddiner.target_signup_policy',true);
 reason text := btrim(coalesce(current_setting('gooddiner.signup_policy_change_reason',true),''));
 actual boolean;
begin
 if current_user <> 'postgres' then raise exception 'SIGNUP_POLICY_OPERATOR_REQUIRED'; end if;
 if expected is null or target is null or expected not in ('staged','required') or target not in ('staged','required') or expected=target then raise exception 'SIGNUP_POLICY_EXPLICIT_TRANSITION_REQUIRED'; end if;
 if char_length(reason) not between 12 and 200 then raise exception 'SIGNUP_POLICY_REASON_REQUIRED'; end if;
 if not exists(select 1 from gd_private.registration_gate where singleton=true and is_open=false and invite_only_enabled=true) then raise exception 'EXISTING_INVITE_POLICY_CHANGED'; end if;
 select required into strict actual from gd_private.signup_captcha_policy where singleton=true for update;
 if actual is distinct from (expected='required') then raise exception 'SIGNUP_POLICY_MISMATCH'; end if;
 if (select count(*) from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal and tgenabled in ('O','A') and ((tgname='gd_auth_registration_gate' and tgfoid=to_regprocedure('gd_private.enforce_registration_gate()')) or (tgname='gd_auth_signup_captcha' and tgfoid=to_regprocedure('gd_private.enforce_signup_captcha()')) or (tgname='gd_auth_signup_metadata_cleanup' and tgfoid=to_regprocedure('gd_private.strip_signup_secrets_on_update()'))))<>3 then raise exception 'SIGNUP_POLICY_TRIGGER_MISSING'; end if;
 update gd_private.signup_captcha_policy set required=(target='required') where singleton=true;
 insert into gd_private.signup_captcha_policy_audit(previous_required,new_required,reason) values(actual,target='required',reason);
 raise notice 'Signup proof policy transitioned from % to %; existing registration rules unchanged',expected,target;
end;
$change$;
commit;
