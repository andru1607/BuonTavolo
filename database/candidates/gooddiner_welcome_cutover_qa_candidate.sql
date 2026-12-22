-- DO NOT APPLY TO HOSTED DATABASE. Executed inside the disposable fixture transaction.
-- One trigger before and after the switch; no live rollout or destructive migration.
do $guard$
begin
 if current_database()<>'gooddiner_welcome_qa' or to_regclass('gd_private.welcome_cutover_fixture_only') is null or not exists(select 1 from gd_private.welcome_cutover_fixture_only where singleton) then raise exception 'CUTOVER_DISPOSABLE_ONLY';end if;
 if exists(select 1 from gd_private.welcome_accounts) or exists(select 1 from gd_private.welcome_awards) or (select enabled from gd_private.welcome_program where singleton) then raise exception 'CUTOVER_NONEMPTY';end if;
 if (select count(*) from pg_trigger where tgrelid='public.reviews'::regclass and not tgisinternal and tgfoid in ('gd_private.award_dinerpass_on_review()'::regprocedure,'gd_private.welcome_on_review_qa()'::regprocedure))<>1 then raise exception 'CUTOVER_TRIGGER_COUNT';end if;
 if (select prosrc from pg_proc where oid='gd_private.award_dinerpass_on_review()'::regprocedure) is distinct from $legacy$
declare n bigint;
begin
 if new.status='published' and (tg_op='INSERT' or old.status is distinct from 'published') then
  perform gd_private.sync_dinerpass_unlocks(new.customer_id);
  if new.rating>=8 then
   n:=gd_private.reward_positive_count(new.customer_id);
   if n>0 and n%10=0 and coalesce((select rewards_enabled from gd_private.business_features where singleton),false) then
    insert into public.vouchers(customer_id,milestone,status) values(new.customer_id,n,'pending') on conflict(customer_id,milestone) do nothing;
   end if;
  end if;
 end if;
 return new;
end $legacy$ then raise exception 'CUTOVER_LEGACY_CHANGED';end if;
end$guard$;
-- Block review writes while changing the routing function, hold until transaction completion.
lock table public.reviews in share row exclusive mode;
create table gd_private.welcome_cutover(singleton boolean primary key check(singleton),starts_at timestamptz not null);
insert into gd_private.welcome_cutover select singleton,starts_at from gd_private.welcome_program;
create table gd_private.welcome_cutover_routes(customer_id uuid primary key references auth.users(id) on delete cascade,route text not null check(route in ('legacy','new')),assigned_at timestamptz not null default clock_timestamp());
alter table gd_private.welcome_cutover enable row level security;
alter table gd_private.welcome_cutover_routes enable row level security;
revoke all on gd_private.welcome_cutover,gd_private.welcome_cutover_routes from public,anon,authenticated,service_role;
-- Fixed cohort policy: existing accounts keep historical rules and carry. A newly
-- created account follows the new program even while ineligible or paused; never fallback.
create function gd_private.welcome_cutover_route(u uuid) returns text language plpgsql security definer set search_path='' as $$
declare selected text;created timestamptz;cutoff timestamptz;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gooddiner-welcome:'||u::text,0));
 select route into selected from gd_private.welcome_cutover_routes where customer_id=u;
 if found then return selected;end if;
 select created_at into created from auth.users where id=u;
 select starts_at into cutoff from gd_private.welcome_cutover where singleton;
 if created is null or cutoff is null then raise exception 'CUTOVER_ACCOUNT_UNKNOWN';end if;
 selected:=case when created<cutoff or exists(select 1 from public.vouchers where customer_id=u) or exists(select 1 from gd_private.review_reward_carry where customer_id=u and expired_positive>0) then 'legacy' else 'new' end;
 insert into gd_private.welcome_cutover_routes(customer_id,route) values(u,selected);
 return selected;
end$$;
revoke all on function gd_private.welcome_cutover_route(uuid) from public,anon,authenticated,service_role;
create or replace function gd_private.welcome_enroll(u uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare created timestamptz;source uuid;cutoff timestamptz;
begin
 if not gd_private.welcome_active() or not gd_private.welcome_customer_ok(u) then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gooddiner-welcome:'||u::text,0));
 if gd_private.welcome_cutover_route(u)<>'new' then return false;end if;
 if exists(select 1 from gd_private.welcome_accounts where customer_id=u) then return true;end if;
 select starts_at into cutoff from gd_private.welcome_program where singleton;
 select created_at into created from auth.users where id=u;
 if created is null or created<cutoff or exists(select 1 from public.vouchers where customer_id=u) or exists(select 1 from gd_private.review_reward_carry where customer_id=u and expired_positive>0) then return false;end if;
 select p.restaurant_id into source from gd_private.welcome_qr_signup_proof p where p.user_id=u and p.slot_number is not null;
 insert into gd_private.welcome_accounts(customer_id,qr_source,enrolled_at,cycle_start,welcome_available) values(u,source,clock_timestamp(),created,source is not null);
 return true;
end$$;
-- Same historical trigger and OID, now exclusive routing. Cosmetics independent.
create or replace function gd_private.award_dinerpass_on_review() returns trigger language plpgsql security definer set search_path='' as $$
declare n bigint;route text;
begin
 if new.status='published' and (tg_op='INSERT' or old.status is distinct from 'published') then
  route:=gd_private.welcome_cutover_route(new.customer_id);
  perform gd_private.sync_dinerpass_unlocks(new.customer_id);
  if new.rating>=8 then
   if route='new' then
    perform gd_private.welcome_refresh(new.customer_id);
   else
    n:=gd_private.reward_positive_count(new.customer_id);
    if n>0 and n%10=0 and coalesce((select rewards_enabled from gd_private.business_features where singleton),false) then
     insert into public.vouchers(customer_id,milestone,status) values(new.customer_id,n,'pending') on conflict(customer_id,milestone) do nothing;
    end if;
   end if;
  end if;
 elsif tg_op='UPDATE' and new.status='published' and new.rating between 8 and 10 and old.rating is distinct from new.rating then
  -- Preserve the new candidate's rating-correction behavior only for new cohort.
  if gd_private.welcome_cutover_route(new.customer_id)='new' then perform gd_private.welcome_refresh(new.customer_id);end if;
 end if;
 return new;
end$$;
-- Intentionally no activation command; fixture tests explicitly enable after assertions.
