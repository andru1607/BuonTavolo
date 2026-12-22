-- Projection of the actual QA legacy award trigger read from pg_get_functiondef.
-- This fixture runs only in the same disposable database; all setup/test changes roll back.
begin;
do $$begin if current_database()<>'gooddiner_welcome_qa' then raise exception 'CUTOVER_FIXTURE_ONLY';end if;end$$;
create table gd_private.welcome_cutover_fixture_only(singleton boolean primary key check(singleton));
insert into gd_private.welcome_cutover_fixture_only values(true);
revoke all on gd_private.welcome_cutover_fixture_only from public,anon,authenticated,service_role;
alter table public.vouchers alter column id set default gen_random_uuid();
alter table public.vouchers add unique(customer_id,milestone);
create table gd_private.qa_cosmetic_calls(customer_id uuid primary key,n int not null);
-- Deliberate stub: tests that the actual old trigger still calls the separate cosmetics path.
-- Does not model actual DinerPass catalog or unlocks.
create function gd_private.sync_dinerpass_unlocks(p_customer uuid) returns integer language plpgsql security definer set search_path='' as $$
begin insert into gd_private.qa_cosmetic_calls values(p_customer,1) on conflict(customer_id) do update set n=gd_private.qa_cosmetic_calls.n+1;return 0;end$$;
create function gd_private.reward_positive_count(p_customer uuid) returns bigint language sql stable set search_path='' as $$
 select coalesce((select expired_positive from gd_private.review_reward_carry where customer_id=p_customer),0)+(select count(*) from public.reviews where customer_id=p_customer and rating>=8 and status='published')
$$;
create function gd_private.award_dinerpass_on_review() returns trigger language plpgsql security definer set search_path='' as $legacy$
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
end $legacy$;
revoke all on function gd_private.award_dinerpass_on_review(),gd_private.sync_dinerpass_unlocks(uuid),gd_private.reward_positive_count(uuid) from public,anon,authenticated,service_role;
-- Mimic pre-cutover state: exactly the historical trigger, no candidate issuance trigger.
drop trigger welcome_review_fixture on public.reviews;
create trigger award_dinerpass_on_review after insert or update of status,rating on public.reviews for each row execute function gd_private.award_dinerpass_on_review();
-- Prior customer already has a claimed voucher and partial historic progress.
insert into gd_private.review_reward_carry values('10000000-0000-4000-8000-000000000007',18);
select public.qa_welcome_visit(7,1,now()-interval '2 days');
select public.qa_welcome_assert(gd_private.reward_positive_count('10000000-0000-4000-8000-000000000007')=19,'before cutover historical carry plus positive review');
select public.qa_welcome_assert((select count(*)=1 from public.vouchers),'before cutover one existing voucher');
update gd_private.welcome_program set starts_at=now()-interval '60 days';
