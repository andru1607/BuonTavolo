-- Catalog-only security preflight. Returns aggregate metadata, never customer rows.
with tables as (
  select c.oid,c.relrowsecurity,n.nspname,
         exists(select 1 from pg_policy p where p.polrelid=c.oid) policy
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where c.relkind in ('r','p') and n.nspname in ('public','gd_private','gd_studio_private','gd_qa')
), funcs as (
  select p.oid,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.prokind='f' and p.prosecdef
)
select
  (select count(*) from tables) tables,
  (select count(*) from tables where not relrowsecurity) missing_rls,
  (select count(*) from tables where not policy) without_policies,
  (select count(*) from tables where not policy and
     (has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))) no_policy_with_direct_access,
  (select count(*) from funcs where has_function_privilege('anon',oid,'EXECUTE')) anon_definer,
  (select count(*) from funcs where has_function_privilege('authenticated',oid,'EXECUTE')) authenticated_definer,
  (select count(*) from funcs where not exists(
     select 1 from unnest(coalesce(proconfig,array[]::text[])) c where c in ('search_path=""','search_path=')
   )) definer_nonempty_or_missing_path,
  (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where c.relkind in ('v','m') and n.nspname='public' and
   (has_table_privilege('anon',c.oid,'SELECT') or has_table_privilege('authenticated',c.oid,'SELECT'))) exposed_views,
  (select count(*) from storage.buckets) storage_buckets;
