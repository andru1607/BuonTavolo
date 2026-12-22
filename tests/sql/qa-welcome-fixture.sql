-- Ephemeral CI only; schema projections match verified QA metadata, not a production dump.
do $$begin if current_database()<>'gooddiner_welcome_qa' then raise exception 'FIXTURE_ONLY';end if;end$$;
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;create schema gd_private;create schema extensions;create extension pgcrypto with schema extensions;
create table auth.users(id uuid primary key,created_at timestamptz not null,email_confirmed_at timestamptz,is_anonymous boolean default false,banned_until timestamptz,deleted_at timestamptz,raw_user_meta_data jsonb default '{}'::jsonb);
create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id),not_after timestamptz);
create function auth.uid() returns uuid language sql stable set search_path='' as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable set search_path='' as $$select jsonb_build_object('session_id',nullif(current_setting('request.jwt.claim.session_id',true),''))$$;
grant usage on schema auth,gd_private to anon,authenticated,service_role;
create table public.profiles(id uuid primary key references auth.users(id),role text not null);
create table public.restaurants(id uuid primary key,owner_id uuid references auth.users(id),name text,verified_at timestamptz,suspended_at timestamptz);
create table gd_private.merchant_licenses(restaurant_id uuid primary key references public.restaurants(id),status text,active_until timestamptz);
create table gd_private.marketing_signup_sources(user_id uuid primary key references auth.users(id),restaurant_id uuid references public.restaurants(id),channel text,created_at timestamptz);
create table gd_private.marketing_referrals(customer_id uuid primary key references auth.users(id),restaurant_id uuid references public.restaurants(id),channel text,created_at timestamptz);
create table gd_private.review_eligibility(customer_id uuid primary key references auth.users(id),adult_verified_at timestamptz,review_consent_at timestamptz);
create table public.visits(id uuid primary key,customer_id uuid references auth.users(id),restaurant_id uuid references public.restaurants(id),checked_in_at timestamptz,visited_on date,status text);
create table public.reviews(id uuid primary key,visit_id uuid unique references public.visits(id),customer_id uuid references auth.users(id),restaurant_id uuid references public.restaurants(id),rater_id uuid,rating int,status text,published_at timestamptz);
create table public.disputes(id uuid primary key,review_id uuid unique references public.reviews(id),customer_id uuid references auth.users(id),status text);
create table public.vouchers(id uuid primary key,customer_id uuid references auth.users(id),milestone int,status text,redeemed_visit_id uuid);
create table gd_private.review_reward_carry(customer_id uuid primary key references auth.users(id),expired_positive bigint);
create table gd_private.business_features(singleton boolean primary key,personal_reviews_enabled boolean,rewards_enabled boolean);
insert into gd_private.business_features values(true,true,true);
-- Synthetic identities: 1/2/3 merchant owners; 4/5 QR customers; 6 ordinary; 7 legacy; 8 unverified; 9 forged late source.
insert into auth.users(id,created_at,email_confirmed_at) select ('10000000-0000-4000-8000-00000000000'||n)::uuid,clock_timestamp()-interval '30 days',clock_timestamp()-interval '29 days' from generate_series(1,9)n where n in (1,2,3,7);
update auth.users set created_at=now()-interval '90 days' where id='10000000-0000-4000-8000-000000000007';
update auth.users set email_confirmed_at=null where id='10000000-0000-4000-8000-000000000008';
insert into auth.sessions select ('20000000-0000-4000-8000-00000000000'||n)::uuid,('10000000-0000-4000-8000-00000000000'||n)::uuid,null from generate_series(1,9)n where n in (1,2,3,7);
insert into public.profiles select id,case when right(id::text,1) in ('1','2','3') then 'merchant' else 'customer' end from auth.users;
insert into public.restaurants select ('30000000-0000-4000-8000-00000000000'||n)::uuid,('10000000-0000-4000-8000-00000000000'||n)::uuid,'Ristorante QA '||n,now()-interval '90 days',null from generate_series(1,3)n;
insert into gd_private.merchant_licenses select id,'active',now()+interval '30 days' from public.restaurants;
insert into gd_private.marketing_signup_sources select id,'30000000-0000-4000-8000-000000000001','flyer',case when right(id::text,1)='9' then now() else created_at end from auth.users where right(id::text,1) in ('4','5','7','8','9');
insert into gd_private.marketing_referrals select user_id,restaurant_id,channel,created_at from gd_private.marketing_signup_sources;
insert into gd_private.review_eligibility select id,now()-interval '29 days',now()-interval '29 days' from auth.users where right(id::text,1) not in ('1','2','3');
insert into public.vouchers values(gen_random_uuid(),'10000000-0000-4000-8000-000000000007',10,'available',null);
-- Fixture helpers only: create authoritative synthetic confirmed visit and review.
create function public.qa_welcome_visit(n int,venue int,t timestamptz,rating int default 9,st text default 'published',vs text default 'confirmed') returns uuid language plpgsql as $$
declare v uuid:=gen_random_uuid();c uuid:=('10000000-0000-4000-8000-00000000000'||n)::uuid;r uuid:=('30000000-0000-4000-8000-00000000000'||venue)::uuid;
begin
 insert into public.visits values(v,c,r,t,(t at time zone 'Europe/Rome')::date,vs);
 insert into public.reviews values(gen_random_uuid(),v,c,r,('10000000-0000-4000-8000-00000000000'||venue)::uuid,rating,st,case when st='published' then t+interval '1 minute' end);
 return v;
end$$;
create function public.qa_welcome_assert(ok boolean,description text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL %',description;end if;raise notice 'PASS %',description;end$$;
revoke all on function public.qa_welcome_visit(int,int,timestamptz,int,text,text) from public,anon,authenticated,service_role;
