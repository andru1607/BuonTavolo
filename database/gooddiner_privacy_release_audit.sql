-- GoodDiner: metadata-only release gate; returns one row per check.
-- Any FAIL blocks release. Run as trusted DB auditor; never expose via public RPC.
with t as (
 select c.oid,n.nspname,c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname in ('public','gd_private') and c.relkind in ('r','p')
), f as (
 select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('publish_guest_review','publish_guest_review_criteria','gooddiner_export_private','gooddiner_privacy_operator_queue','read_booking_reputation','read_shared_dinerpass_reviews','gooddiner_no_show_feedback','gooddiner_review_moderation')
), checks as (
 select '01_rls_all' as check_name, count(*)>0 and bool_and(relrowsecurity) as ok from t
 union all select '02_private_no_direct_client_grants',count(*)>0 and not bool_or(has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege('anon',oid,'SELECT,INSERT,UPDATE,REFERENCES') or has_any_column_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,REFERENCES')) from t where nspname='gd_private'
 union all select '03_public_no_anon_direct_read',count(*)>0 and not bool_or(has_any_column_privilege('anon',oid,'SELECT')) from t where nspname='public'
 union all select '04_review_no_direct_client_write',not (has_any_column_privilege('authenticated','public.reviews','INSERT,UPDATE') or has_table_privilege('authenticated','public.reviews','DELETE,TRUNCATE') or has_any_column_privilege('anon','public.reviews','INSERT,UPDATE') or has_table_privilege('anon','public.reviews','DELETE,TRUNCATE'))
 union all select '05_sensitive_rpcs_no_anon',count(distinct proname) filter(where proname<>'publish_guest_review_criteria')=7 and not bool_or(has_function_privilege('anon',oid,'EXECUTE')) from f
 union all select '06_cross_venue_sharing_off',coalesce((select not enabled from gd_private.reputation_release where singleton=true),false) and coalesce((select not enabled from gd_private.booking_reputation_release where singleton=true),false)
 union all select '07_personal_review_feature_preserved',coalesce((select personal_reviews_enabled from gd_private.business_features where singleton=true),false) and (
   (not exists(select 1 from f where proname='publish_guest_review_criteria') and coalesce((select bool_and(has_function_privilege('authenticated',oid,'EXECUTE')) from f where proname='publish_guest_review'),false))
   or (coalesce((select bool_and(has_function_privilege('authenticated',oid,'EXECUTE')) from f where proname='publish_guest_review_criteria'),false)
   and not exists(select 1 from f where proname='publish_guest_review' and has_function_privilege('authenticated',oid,'EXECUTE')))
 )
 union all select '08_review_eligibility_trigger_present',exists(select 1 from pg_trigger where tgrelid='public.reviews'::regclass and tgname='gd_require_review_eligibility' and tgenabled in ('O','A') and not tgisinternal)
)
select check_name,case when ok is true then 'PASS' else 'FAIL' end as result from checks order by check_name;
