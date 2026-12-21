-- Read-only operator gate; run AFTER staging the candidate migration.
-- Default expects required=true. For staged OFF checks use a separate session
-- with SET gooddiner.expected_signup_policy='staged' before running this file.
-- No account data, keys, or proof digests are returned.
begin read only;
do $gate$
declare
 expected text := coalesce(nullif(current_setting('gooddiner.expected_signup_policy',true),''),'required');
 actual boolean;
begin
 if expected not in ('required','staged') then raise exception 'INVALID_EXPECTED_POLICY'; end if;
 if to_regclass('gd_private.signup_captcha_policy') is null
 or to_regclass('gd_private.signup_captcha_receipts') is null
 or to_regclass('gd_private.signup_captcha_policy_audit') is null
 or to_regprocedure('public.gd_issue_signup_receipt(text,text)') is null then raise exception 'SIGNUP_PROOF_NOT_INSTALLED'; end if;
 select required into strict actual from gd_private.signup_captcha_policy where singleton=true;
 if actual is distinct from (expected='required') then raise exception 'SIGNUP_POLICY_MISMATCH'; end if;
 if not exists(select 1 from gd_private.registration_gate where singleton=true and is_open=false and invite_only_enabled=true) then raise exception 'EXISTING_INVITE_POLICY_CHANGED'; end if;
 if not exists(select 1 from pg_trigger where tgrelid='auth.users'::regclass and tgname='gd_auth_registration_gate' and not tgisinternal and tgenabled in ('O','A') and tgfoid=to_regprocedure('gd_private.enforce_registration_gate()')) then raise exception 'REGISTRATION_TRIGGER_MISSING'; end if;
 if not exists(select 1 from pg_trigger where tgrelid='auth.users'::regclass and tgname='gd_auth_signup_captcha' and not tgisinternal and tgenabled in ('O','A') and tgfoid=to_regprocedure('gd_private.enforce_signup_captcha()') and tgtype=7) then raise exception 'SIGNUP_INSERT_GUARD_MISSING'; end if;
 if not exists(select 1 from pg_trigger where tgrelid='auth.users'::regclass and tgname='gd_auth_signup_metadata_cleanup' and not tgisinternal and tgenabled in ('O','A') and tgfoid=to_regprocedure('gd_private.strip_signup_secrets_on_update()') and tgtype=19) then raise exception 'METADATA_CLEANUP_MISSING'; end if;
 if (select count(*) from pg_class where oid in ('gd_private.signup_captcha_policy'::regclass,'gd_private.signup_captcha_receipts'::regclass,'gd_private.signup_captcha_policy_audit'::regclass) and relrowsecurity)<>3 then raise exception 'SIGNUP_RLS_MISSING'; end if;
 if has_function_privilege('anon','public.gd_issue_signup_receipt(text,text)','execute')
 or has_function_privilege('authenticated','public.gd_issue_signup_receipt(text,text)','execute')
 or has_function_privilege('supabase_auth_admin','public.gd_issue_signup_receipt(text,text)','execute')
 or not has_function_privilege('service_role','public.gd_issue_signup_receipt(text,text)','execute') then raise exception 'SIGNUP_ISSUER_PRIVILEGE_MISMATCH'; end if;
 if exists(select 1 from unnest(array['anon','authenticated','supabase_auth_admin']) as roles(role_name)
 cross join unnest(array['gd_private.signup_captcha_policy','gd_private.signup_captcha_receipts','gd_private.signup_captcha_policy_audit']) as tables(table_name)
 where has_table_privilege(role_name,table_name,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) then raise exception 'SIGNUP_PRIVATE_TABLE_PRIVILEGE_LEAK'; end if;
 if exists(select 1 from pg_proc where oid=to_regprocedure('public.gd_issue_signup_receipt(text,text)') and prosecdef) then raise exception 'ISSUER_MUST_USE_INVOKER'; end if;
 if has_table_privilege('service_role','gd_private.signup_captcha_policy_audit','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_table_privilege('service_role','gd_private.signup_captcha_policy','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then raise exception 'SIGNUP_POLICY_SERVICE_PRIVILEGE_LEAK'; end if;
 raise notice 'PASS signup proof release gate: %; private DB configuration only, not a Cloudflare test',expected;
end;
$gate$;
commit;
