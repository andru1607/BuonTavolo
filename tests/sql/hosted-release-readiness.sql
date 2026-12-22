-- Read-only release preflight. Run only on the already identified GoodDiner QA project.
-- Aggregate results only; no account IDs, tokens, credentials or payloads.
with app_tables as (
 select c.oid,c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname in ('public','gd_private','gd_studio_private','gd_qa') and c.relkind in ('r','p')
), public_rpc as (
 select p.oid,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.prosecdef
)
select
 (select count(*) from app_tables) as application_tables,
 (select count(*) from app_tables where not relrowsecurity) as tables_without_rls,
 (select count(*) from public_rpc where has_function_privilege('anon',oid,'execute')) as anonymous_privileged_rpc,
 (select count(*) from public_rpc where has_function_privilege('authenticated',oid,'execute')) as signed_in_privileged_rpc,
 (select count(*) from public_rpc where has_function_privilege('authenticated',oid,'execute') and not coalesce(proconfig @> array['search_path=""'],false)) as privileged_rpc_without_empty_path,
 (select count(*) from gd_studio_private.operators) as studio_operators,
 (select count(*) from gd_studio_private.operators o where exists(select 1 from auth.mfa_factors f where f.user_id=o.user_id and f.status='verified')) as operators_with_verified_mfa,
 (select count(*) from gd_private.push_devices) as push_devices,
 (select count(*) from gd_private.push_settings where public_key is not null and secret_id is not null) as push_configured,
 (select coalesce(bool_or(enabled),false) from gd_private.booking_email_settings) as booking_email_enabled,
 (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'gooddiner_welcome_%') as welcome_rpcs,
 (select count(*) from pg_trigger where tgrelid='public.reviews'::regclass and not tgisinternal and tgenabled<>'D' and tgfoid=to_regprocedure('gd_private.award_dinerpass_on_review()')) as legacy_reward_triggers,
 to_regclass('gd_private.welcome_program') is not null as welcome_program_present;
