-- QA-only candidate; apply after the exact private staff scope candidate.
-- Never activate or deploy to live; no e-mail delivery or staff UI here.
do $$ begin
 if not exists(select 1 from pg_trigger where tgrelid='auth.users'::regclass and tgname='gd_qa_block_external_signup' and tgenabled='O')
 or (select count(*) from auth.users)<>5
 or exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid')
 or exists(select 1 from auth.sessions)
 or to_regclass('gd_private.staff_agenda_assignments') is null then raise exception 'SYNTHETIC_QA_ONLY';end if;
end $$;
-- License predicate matches the existing merchant access contract; no billing data is exposed.
create function gd_private.staff_venue_licensed(p_restaurant uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from gd_private.merchant_licenses m where m.restaurant_id=p_restaurant and m.status in ('trialing','active') and m.active_until>now());
$$;
revoke all on function gd_private.staff_venue_licensed(uuid) from public,anon,authenticated,service_role;
create table gd_private.staff_agenda_invites(
 id uuid primary key default gen_random_uuid(),
 restaurant_id uuid not null references public.restaurants(id) on delete cascade,
 granted_by uuid not null references auth.users(id) on delete cascade,
 email_digest bytea not null check(octet_length(email_digest)=32),
 token_digest bytea not null unique check(octet_length(token_digest)=32),
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 accepted_at timestamptz,
 cancelled_at timestamptz,
 assignment_id uuid references gd_private.staff_agenda_assignments(id) on delete cascade,
 check(expires_at>created_at),
 check((accepted_at is null)=(assignment_id is null)),
 check(accepted_at is null or cancelled_at is null)
);
alter table gd_private.staff_agenda_invites enable row level security;
revoke all on gd_private.staff_agenda_invites from public,anon,authenticated,service_role;
create function gd_private.staff_actor_valid() returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from auth.users u where u.id=auth.uid() and u.email_confirmed_at is not null and u.email is not null and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<=now()));
$$;
revoke all on function gd_private.staff_actor_valid() from public,anon,authenticated,service_role;
create function public.gooddiner_staff_invite_create(p_restaurant uuid,p_email text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); email_norm text:=lower(btrim(p_email)); token text; invite_id uuid; expires timestamptz;
begin
 if not gd_private.staff_actor_valid() or email_norm is null or length(email_norm)>254 or email_norm !~ '^[^[:space:]<>@,;]+@[^[:space:]<>@,;]+\.[^[:space:]<>@,;]+$' then raise exception 'STAFF_DENIED';end if;
 perform 1 from public.restaurants r where r.id=p_restaurant and r.owner_id=actor and r.verified_at is not null and r.suspended_at is null for update;
 if not found or not gd_private.staff_venue_licensed(p_restaurant) or exists(select 1 from auth.users u where u.id=actor and lower(btrim(u.email))=email_norm) then raise exception 'STAFF_DENIED';end if;
 if (select count(*) from gd_private.staff_agenda_invites i where i.granted_by=actor and i.restaurant_id=p_restaurant and i.created_at>clock_timestamp()-interval '24 hours')>=20 then raise exception 'STAFF_INVITE_RATE_LIMIT';end if;
 if exists(select 1 from gd_private.staff_agenda_invites i where i.restaurant_id=p_restaurant and i.email_digest=extensions.digest(email_norm,'sha256') and i.accepted_at is null and i.cancelled_at is null and i.expires_at>clock_timestamp()) then raise exception 'STAFF_INVITE_PENDING';end if;
 token:=encode(extensions.gen_random_bytes(32),'hex');expires:=clock_timestamp()+interval '24 hours';
 insert into gd_private.staff_agenda_invites(restaurant_id,granted_by,email_digest,token_digest,expires_at) values(p_restaurant,actor,extensions.digest(email_norm,'sha256'),extensions.digest(token,'sha256'),expires) returning id into invite_id;
 return jsonb_build_object('invite_id',invite_id,'token',token,'expires_at',expires);
end $$;
create function public.gooddiner_staff_invite_accept(p_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); venue uuid; own uuid; inv gd_private.staff_agenda_invites%rowtype; assignment uuid; ts timestamptz;
begin
 if not gd_private.staff_actor_valid() or p_token is null or p_token !~ '^[a-f0-9]{64}$' or exists(select 1 from public.restaurants r where r.owner_id=actor) then raise exception 'STAFF_DENIED';end if;
 select i.restaurant_id into venue from gd_private.staff_agenda_invites i where i.token_digest=extensions.digest(p_token,'sha256');
 if not found then raise exception 'STAFF_INVITE_INVALID';end if;
 select r.owner_id into own from public.restaurants r where r.id=venue and r.verified_at is not null and r.suspended_at is null for update;
 if not found or not gd_private.staff_venue_licensed(venue) then raise exception 'STAFF_INVITE_INVALID';end if;
 select * into inv from gd_private.staff_agenda_invites i where i.token_digest=extensions.digest(p_token,'sha256') for update;
 ts:=clock_timestamp();
 if not found or inv.restaurant_id<>venue or inv.granted_by<>own or inv.granted_by=actor or inv.accepted_at is not null or inv.cancelled_at is not null or inv.expires_at<=ts or not exists(select 1 from auth.users u where u.id=actor and extensions.digest(lower(btrim(u.email)),'sha256')=inv.email_digest) then raise exception 'STAFF_INVITE_INVALID';end if;
 begin
  insert into gd_private.staff_agenda_assignments(staff_user_id,restaurant_id,granted_by,accepted_at) values(actor,venue,own,ts) returning id into assignment;
 exception when unique_violation then raise exception 'STAFF_ALREADY_ASSIGNED';end;
 update gd_private.staff_agenda_invites set accepted_at=ts,assignment_id=assignment where id=inv.id;
 return jsonb_build_object('assignment_id',assignment,'restaurant_id',venue);
end $$;
create function public.gooddiner_staff_revoke(p_restaurant uuid,p_invite uuid default null,p_assignment uuid default null) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not gd_private.staff_actor_valid() or ((p_invite is null)=(p_assignment is null)) then raise exception 'STAFF_DENIED';end if;
 perform 1 from public.restaurants r where r.id=p_restaurant and r.owner_id=auth.uid() for update;
 if not found then raise exception 'STAFF_DENIED';end if;
 if p_invite is not null then
  update gd_private.staff_agenda_invites set cancelled_at=clock_timestamp() where id=p_invite and restaurant_id=p_restaurant and accepted_at is null and cancelled_at is null;
 else
  update gd_private.staff_agenda_assignments set revoked_at=clock_timestamp() where id=p_assignment and restaurant_id=p_restaurant and revoked_at is null;
 end if;
 return found;
end $$;
create function public.gooddiner_staff_agenda(p_restaurant uuid,p_day date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'Europe/Rome')::date; lo timestamptz; hi timestamptz; result jsonb;
begin
 if not gd_private.staff_agenda_allowed(p_restaurant) or not gd_private.staff_venue_licensed(p_restaurant) or p_day is null or p_day<today-30 or p_day>today+90 then raise exception 'STAFF_DENIED';end if;
 lo:=p_day::timestamp at time zone 'Europe/Rome';hi:=(p_day+1)::timestamp at time zone 'Europe/Rome';
 select jsonb_build_object('bookings',coalesce(jsonb_agg(to_jsonb(x)-'row_num' order by x.starts_at,x.id) filter(where x.row_num<=500),'[]'::jsonb),'truncated',count(*)>500) into result from (
  select b.id,b.restaurant_id,b.booking_name,b.starts_at,b.party,b.status,b.arrived_at,b.seating_minutes,row_number() over(order by b.starts_at,b.id) as row_num
  from gd_private.bookings b where b.restaurant_id=p_restaurant and b.starts_at>=lo and b.starts_at<hi order by b.starts_at,b.id limit 501
 ) x;
 return result;
end $$;
-- Dedicated context and owner roster return only identifiers and operational state.
-- Never use a client-supplied role or venue to authorize an assignment.
create function public.gooddiner_staff_context() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v uuid;
begin
 if not gd_private.staff_actor_valid() then raise exception 'STAFF_DENIED';end if;
 select s.restaurant_id into v from gd_private.staff_agenda_assignments s where s.staff_user_id=auth.uid() and s.revoked_at is null and gd_private.staff_agenda_allowed(s.restaurant_id) and gd_private.staff_venue_licensed(s.restaurant_id);
 return jsonb_build_object('restaurant_id',v);
end $$;
create function public.gooddiner_staff_roster(p_restaurant uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 -- A former/expired license must not block removal of existing delegated access.
 if not gd_private.staff_actor_valid() or not exists(select 1 from public.restaurants r where r.id=p_restaurant and r.owner_id=auth.uid()) then raise exception 'STAFF_DENIED';end if;
 select jsonb_build_object(
 'restaurant_id',p_restaurant,
 'invites',coalesce((select jsonb_agg(to_jsonb(x) order by x.expires_at,x.id) from (select i.id,i.created_at,i.expires_at from gd_private.staff_agenda_invites i where i.restaurant_id=p_restaurant and i.granted_by=auth.uid() and i.cancelled_at is null and i.accepted_at is null and i.expires_at>now() order by i.expires_at,i.id limit 100) x),'[]'::jsonb),
 'assignments',coalesce((select jsonb_agg(to_jsonb(x) order by x.accepted_at,x.id) from (select s.id,s.accepted_at,coalesce(nullif(btrim(p.nickname),''),'Responsabile di sala') as display_name from gd_private.staff_agenda_assignments s left join public.profiles p on p.id=s.staff_user_id where s.restaurant_id=p_restaurant and s.granted_by=auth.uid() and s.revoked_at is null order by s.accepted_at,s.id limit 100) x),'[]'::jsonb)
 ) into result;
 return result;
end $$;
revoke all on function public.gooddiner_staff_context(),public.gooddiner_staff_roster(uuid) from public,anon,authenticated,service_role;
grant execute on function public.gooddiner_staff_context(),public.gooddiner_staff_roster(uuid) to authenticated;
revoke all on function public.gooddiner_staff_invite_create(uuid,text),public.gooddiner_staff_invite_accept(text),public.gooddiner_staff_revoke(uuid,uuid,uuid),public.gooddiner_staff_agenda(uuid,date) from public,anon,authenticated,service_role;
grant execute on function public.gooddiner_staff_invite_create(uuid,text),public.gooddiner_staff_invite_accept(text),public.gooddiner_staff_revoke(uuid,uuid,uuid),public.gooddiner_staff_agenda(uuid,date) to authenticated;
