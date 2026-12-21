-- Synthetic hosted QA only; contains exact core and rollback.
begin;
set local lock_timeout='3s';
do $$ begin
 if not exists(select 1 from pg_trigger where tgname='gd_qa_block_external_signup' and tgenabled='O')
 or (select count(*) from auth.users)<>5
 or exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid')
 or exists(select 1 from auth.sessions) then raise exception 'SYNTHETIC_QA_ONLY';end if;
 if to_regclass('gd_private.staff_agenda_assignments') is not null then raise exception 'STAFF_CANDIDATE_ALREADY_PRESENT';end if;
end $$;
-- Private authorization core, not a feature activation. No exposed RPC, email or UI.
create table gd_private.staff_agenda_assignments(
 id uuid primary key default gen_random_uuid(),
 staff_user_id uuid not null references auth.users(id) on delete cascade,
 restaurant_id uuid not null references public.restaurants(id) on delete cascade,
 granted_by uuid not null references auth.users(id) on delete cascade,
 accepted_at timestamptz not null default now(),
 revoked_at timestamptz,
 check(staff_user_id<>granted_by),
 check(revoked_at is null or revoked_at>=accepted_at)
);
create unique index gd_staff_one_active_venue on gd_private.staff_agenda_assignments(staff_user_id) where revoked_at is null;
alter table gd_private.staff_agenda_assignments enable row level security;
revoke all on gd_private.staff_agenda_assignments from public,anon,authenticated,service_role;
-- Future SECURITY DEFINER agenda RPC must call this with auth.uid(), never a caller-supplied user id.
-- No access to reviews, client reputation, reports, payments or other owner operations is granted.
create function gd_private.staff_agenda_allowed(p_restaurant uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(
  select 1 from gd_private.staff_agenda_assignments s
  join public.restaurants r on r.id=s.restaurant_id and r.owner_id=s.granted_by
  join auth.users u on u.id=s.staff_user_id
  where s.staff_user_id=auth.uid() and s.restaurant_id=p_restaurant
    and s.revoked_at is null and r.verified_at is not null and r.suspended_at is null
    and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
    and (u.banned_until is null or u.banned_until<=now())
    and not exists(select 1 from public.restaurants own where own.owner_id=u.id)
 );
$$;
revoke all on function gd_private.staff_agenda_allowed(uuid) from public,anon,authenticated,service_role;
do $qa$
declare ca uuid; cb uuid; ma uuid; mb uuid; ra uuid; rb uuid; sid uuid;
begin
 select id into strict ca from auth.users where email='customer-b@gooddiner-qa.invalid';
 select id into strict cb from auth.users where email='customer-a@gooddiner-qa.invalid';
 select id into strict ma from auth.users where email='merchant-a@gooddiner-qa.invalid';
 select id into strict mb from auth.users where email='merchant-b@gooddiner-qa.invalid';
 select id into strict ra from public.restaurants where owner_id=ma;
 select id into strict rb from public.restaurants where owner_id=mb;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) r where has_table_privilege(r,'gd_private.staff_agenda_assignments','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege(r,'gd_private.staff_agenda_allowed(uuid)','EXECUTE')) then raise exception 'FAIL_DIRECT_PRIVILEGES';end if;
 if not exists(select 1 from pg_class where oid='gd_private.staff_agenda_assignments'::regclass and relrowsecurity) then raise exception 'FAIL_RLS';end if;
 perform set_config('request.jwt.claim.sub',ca::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'role','authenticated','aal','aal1')::text,true);
 if gd_private.staff_agenda_allowed(ra) then raise exception 'FAIL_UNASSIGNED_CUSTOMER';end if;
 insert into gd_private.staff_agenda_assignments(staff_user_id,restaurant_id,granted_by) values(ca,ra,ma) returning id into sid;
 if not gd_private.staff_agenda_allowed(ra) then raise exception 'FAIL_ASSIGNED';end if;
 if gd_private.staff_agenda_allowed(rb) or gd_private.staff_agenda_allowed(null) then raise exception 'FAIL_WRONG_VENUE';end if;
 begin insert into gd_private.staff_agenda_assignments(staff_user_id,restaurant_id,granted_by) values(ca,rb,mb);raise exception 'FAIL_SECOND_ASSIGNMENT';exception when unique_violation then null;end;
 perform set_config('request.jwt.claim.sub',cb::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',cb,'role','authenticated','aal','aal1')::text,true);
 if gd_private.staff_agenda_allowed(ra) then raise exception 'FAIL_ACCOUNT_SWITCH';end if;
 perform set_config('request.jwt.claim.sub',ca::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'role','authenticated','aal','aal1')::text,true);
 update public.restaurants set suspended_at=now() where id=ra;
 if gd_private.staff_agenda_allowed(ra) then raise exception 'FAIL_SUSPENDED_VENUE';end if;
 update public.restaurants set suspended_at=null where id=ra;
 update gd_private.staff_agenda_assignments set granted_by=mb where id=sid;
 if gd_private.staff_agenda_allowed(ra) then raise exception 'FAIL_STALE_OWNER';end if;
 update gd_private.staff_agenda_assignments set granted_by=ma where id=sid;
 update gd_private.staff_agenda_assignments set revoked_at=now() where id=sid;
 if gd_private.staff_agenda_allowed(ra) then raise exception 'FAIL_REVOKE';end if;
 insert into gd_private.staff_agenda_assignments(staff_user_id,restaurant_id,granted_by) values(ca,rb,mb);
 if not gd_private.staff_agenda_allowed(rb) or gd_private.staff_agenda_allowed(ra) then raise exception 'FAIL_REASSIGN';end if;
 insert into gd_private.staff_agenda_assignments(staff_user_id,restaurant_id,granted_by) values(ma,rb,mb);
 perform set_config('request.jwt.claim.sub',ma::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ma,'role','authenticated','aal','aal1')::text,true);
 if gd_private.staff_agenda_allowed(rb) then raise exception 'FAIL_OWNER_AS_STAFF';end if;
end $qa$;
rollback;
select 'PASS' as grants,'PASS' as rls,'PASS' as unassigned,'PASS' as assigned,'PASS' as other_venue,'PASS' as single_venue,'PASS' as account_switch,'PASS' as suspended,'PASS' as stale_owner,'PASS' as revoked,'PASS' as reassigned,'PASS' as owner_not_staff,to_regclass('gd_private.staff_agenda_assignments') is null as rolled_back;
