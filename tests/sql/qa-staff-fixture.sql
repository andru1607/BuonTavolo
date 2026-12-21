-- Disposable CI PostgreSQL only. No Supabase credentials, data or network.
do $$ begin if current_database()<>'gooddiner_staff_qa' then raise exception 'WRONG_FIXTURE_DATABASE';end if;end $$;
create role anon nologin;create role authenticated nologin;create role service_role nologin;
create schema auth;create schema gd_private;create schema extensions;
create extension pgcrypto with schema extensions;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous boolean default false,banned_until timestamptz);
create table auth.sessions(id uuid primary key);
create function auth.uid() returns uuid language sql stable set search_path='' as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated;
create table public.restaurants(id uuid primary key,owner_id uuid references auth.users(id),verified_at timestamptz,suspended_at timestamptz);
create table gd_private.merchant_licenses(restaurant_id uuid primary key references public.restaurants(id),status text not null,active_until timestamptz not null);
create table public.profiles(id uuid primary key references auth.users(id),nickname text);
create table gd_private.bookings(id uuid primary key,restaurant_id uuid references public.restaurants(id),customer_id uuid,booking_name text,starts_at timestamptz,party int,status text,arrived_at timestamptz,seating_minutes int,voucher_id uuid,discount_percent int,no_show_dispute_reason text);
insert into auth.users(id,email,email_confirmed_at) values
 ('10000000-0000-4000-8000-000000000001','merchant-a@gooddiner-qa.invalid',now()),
 ('10000000-0000-4000-8000-000000000002','merchant-b@gooddiner-qa.invalid',now()),
 ('10000000-0000-4000-8000-000000000003','customer-a@gooddiner-qa.invalid',now()),
 ('10000000-0000-4000-8000-000000000004','customer-b@gooddiner-qa.invalid',now()),
 ('10000000-0000-4000-8000-000000000005','operator@gooddiner-qa.invalid',now());
create function auth.block_fixture_signup() returns trigger language plpgsql as $$begin raise exception 'SYNTHETIC_FIXTURE_CLOSED';end$$;
create trigger gd_qa_block_external_signup before insert on auth.users for each row execute function auth.block_fixture_signup();
insert into public.restaurants values ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',now(),null),('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',now(),null);
insert into gd_private.merchant_licenses select id,'trialing',now()+interval '30 days' from public.restaurants;
insert into public.profiles select id,case email when 'customer-b@gooddiner-qa.invalid' then 'Responsabile QA' else 'Profilo QA' end from auth.users;
insert into gd_private.bookings(id,restaurant_id,customer_id,booking_name,starts_at,party,status,seating_minutes,discount_percent,no_show_dispute_reason) values
 ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','Synthetic guest A',now(),2,'confirmed',90,20,'PRIVATE FIXTURE'),
 ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003','Synthetic guest B',now(),3,'confirmed',90,20,'PRIVATE FIXTURE');
