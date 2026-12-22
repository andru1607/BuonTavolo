-- Hosted GoodDiner QA only: stage 1, storage only. Original disposable SQL stays unchanged.
-- No RPC, auth/review trigger, activation, real user writes or legacy changes.
do $guard$
begin
 if to_regclass('gd_qa.browser_test_lease') is null then raise exception 'WELCOME_HOSTED_QA_ONLY';end if;
 if exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) then raise exception 'QA_BROWSER_BUSY';end if;
 if (select md5(pg_get_functiondef(to_regprocedure('gd_private.award_dinerpass_on_review()')))) is distinct from '90ad5cd145cedc6276706ec3b6626fba' then raise exception 'WELCOME_LEGACY_CHANGED';end if;
 if (select count(*) from pg_trigger where tgrelid='public.reviews'::regclass and not tgisinternal and tgenabled<>'D' and tgfoid=to_regprocedure('gd_private.award_dinerpass_on_review()'))<>1 then raise exception 'WELCOME_LEGACY_TRIGGER_COUNT';end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='gd_private' and c.relname like 'welcome_%') or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','gd_private') and p.proname like '%welcome_%') then raise exception 'WELCOME_ALREADY_PRESENT';end if;
end $guard$;
create table gd_private.welcome_program(singleton boolean primary key check(singleton),enabled boolean not null default false,starts_at timestamptz not null,allocated_slots integer not null default 0 check(allocated_slots between 0 and 500));
create table gd_private.welcome_offers(restaurant_id uuid primary key references public.restaurants(id),owner_id uuid not null references auth.users(id),coffee boolean not null,discount boolean not null,updated_at timestamptz not null);
create table gd_private.welcome_accounts(customer_id uuid primary key references auth.users(id) on delete cascade,qr_source uuid references public.restaurants(id),enrolled_at timestamptz not null,cycle_start timestamptz not null,cycle_no int not null default 1 check(cycle_no>0),welcome_available boolean not null);
create table gd_private.welcome_awards(id uuid primary key default gen_random_uuid(),customer_id uuid not null references gd_private.welcome_accounts(customer_id) on delete cascade,cycle_no int not null,kind text not null check(kind in ('coffee','discount20')),threshold int not null check(threshold in (5,10)),matured_at timestamptz not null,expires_at timestamptz not null,selected_venue uuid references public.restaurants(id),code text unique,redeemed_at timestamptz,redeemed_visit_id uuid unique references public.visits(id),unique(customer_id,cycle_no),check(expires_at=matured_at+interval '60 days'),check((selected_venue is null)=(code is null)),check((redeemed_at is null)=(redeemed_visit_id is null)),check(redeemed_at is null or code is not null));
create table gd_private.welcome_award_visits(award_id uuid references gd_private.welcome_awards(id) on delete cascade,visit_id uuid unique references public.visits(id),primary key(award_id,visit_id));
create table gd_private.welcome_award_venues(award_id uuid references gd_private.welcome_awards(id) on delete cascade,restaurant_id uuid references public.restaurants(id),owner_id uuid not null references auth.users(id),primary key(award_id,restaurant_id));
alter table gd_private.welcome_program enable row level security;
alter table gd_private.welcome_offers enable row level security;
alter table gd_private.welcome_accounts enable row level security;
alter table gd_private.welcome_awards enable row level security;
alter table gd_private.welcome_award_visits enable row level security;
alter table gd_private.welcome_award_venues enable row level security;
revoke all on gd_private.welcome_program,gd_private.welcome_offers,gd_private.welcome_accounts,gd_private.welcome_awards,gd_private.welcome_award_visits,gd_private.welcome_award_venues from public,anon,authenticated,service_role;
create table gd_private.welcome_qr_campaigns(id uuid primary key default gen_random_uuid(),restaurant_id uuid not null references public.restaurants(id),owner_id uuid not null references auth.users(id),token_digest bytea not null unique check(octet_length(token_digest)=32),issued_at timestamptz not null,revoked_at timestamptz);
create unique index welcome_qr_one_active on gd_private.welcome_qr_campaigns(restaurant_id) where revoked_at is null;
create table gd_private.welcome_qr_signup_proof(user_id uuid primary key references auth.users(id) on delete cascade deferrable initially deferred,campaign_id uuid not null references gd_private.welcome_qr_campaigns(id),restaurant_id uuid not null references public.restaurants(id),captured_at timestamptz not null,slot_number integer unique check(slot_number between 1 and 500),slot_assigned_at timestamptz,check((slot_number is null)=(slot_assigned_at is null)));
alter table gd_private.welcome_qr_campaigns enable row level security;
alter table gd_private.welcome_qr_signup_proof enable row level security;
revoke all on gd_private.welcome_qr_campaigns,gd_private.welcome_qr_signup_proof from public,anon,authenticated,service_role;
-- No implicit cohort cutoff: future activation requires an explicit approved start time.
insert into gd_private.welcome_program(singleton,enabled,starts_at) values(true,false,'infinity'::timestamptz);
