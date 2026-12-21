-- Candidate only. Synthetic hosted QA guard; never publish or apply to production.
-- No exposed RPC, invitations, user-facing access or activation. Still requires legal review, verified invite/accept/revoke and UI integration.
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
