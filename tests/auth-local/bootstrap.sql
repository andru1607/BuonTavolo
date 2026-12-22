-- Local Auth only. PostgreSQL database is created from scratch by CI.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
-- Disposable API login: only client roles, never the service or database-owner role.
create role gd_qa_rest_login login noinherit password 'fixture_local_rest_only';
grant anon, authenticated to gd_qa_rest_login;
create role supabase_auth_admin login password 'fixture_local_auth_only';
create schema auth authorization supabase_auth_admin;
create schema extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
grant usage on schema extensions to supabase_auth_admin;
grant usage,create on schema public to supabase_auth_admin;
alter role supabase_auth_admin set search_path = auth,public,extensions;
create schema gd_private;
