-- Disposable fixture only, no hosted Auth access.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema gd_private;
grant usage on schema gd_private to anon,authenticated,service_role;
create table auth.users(id uuid primary key,email_confirmed_at timestamptz,banned_until timestamptz,is_anonymous boolean);
create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),not_after timestamptz);
create table public.profiles(id uuid primary key references auth.users(id),role text);
create table public.restaurants(id uuid primary key,owner_id uuid references auth.users(id),verified_at timestamptz,suspended_at timestamptz);
create table public.visits(id uuid primary key,customer_id uuid references auth.users(id),restaurant_id uuid references public.restaurants(id),checked_in_at timestamptz,status text);
create table gd_private.merchant_licenses(restaurant_id uuid primary key references public.restaurants(id),status text,active_until timestamptz);
insert into auth.users select ('00000000-0000-0000-0000-00000000000'||n)::uuid,now(),null,false from generate_series(1,5)n;
insert into auth.sessions select ('10000000-0000-0000-0000-00000000000'||n)::uuid,('00000000-0000-0000-0000-00000000000'||n)::uuid,null from generate_series(1,5)n;
insert into public.profiles select id,'customer' from auth.users;
insert into public.restaurants values ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003',now(),null),('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000004',now(),null);
insert into gd_private.merchant_licenses select id,'active',now()+interval '1 day' from public.restaurants;
insert into public.visits values
 ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',now()-interval '10 minutes','confirmed'),
 ('30000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002',now()-interval '10 minutes','confirmed'),
 ('30000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',now()-interval '3 hours','confirmed'),
 ('30000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',now()-interval '10 minutes','voided');
