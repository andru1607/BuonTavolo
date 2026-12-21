-- CANDIDATE ONLY. No hosted deployment. Test in disposable DB first.
-- Private binary persistence avoids bearer URLs and makes replacement/removal atomic.
begin;
create role gd_photo_gateway nologin noinherit nobypassrls;
grant usage on schema gd_private to gd_photo_gateway;
create table gd_private.customer_photo_private (
 customer_id uuid primary key references auth.users(id) on delete cascade,
 revision uuid not null unique default gen_random_uuid(),
 jpeg bytea not null check (octet_length(jpeg) between 4 and 200000),
 updated_at timestamptz not null default clock_timestamp()
);
create table gd_private.customer_photo_visit_grant (
 visit_id uuid primary key references public.visits(id) on delete cascade,
 customer_id uuid not null references auth.users(id) on delete cascade,
 revision uuid not null references gd_private.customer_photo_private(revision) on delete cascade,
 restaurant_id uuid not null references public.restaurants(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 granted_at timestamptz not null,
 expires_at timestamptz not null check(expires_at > granted_at)
);
alter table gd_private.customer_photo_private enable row level security;
alter table gd_private.customer_photo_visit_grant enable row level security;
revoke all on gd_private.customer_photo_private,gd_private.customer_photo_visit_grant from public,anon,authenticated,service_role,gd_photo_gateway;

-- Only the future trusted gateway can call these functions. It MUST derive actor/session
-- from verified Auth, not user input. Do not expose gd_private to PostgREST.
create function gd_private.photo_session_valid(p_actor uuid,p_session uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u join auth.sessions s on s.user_id=u.id
 where u.id=p_actor and s.id=p_session and u.email_confirmed_at is not null
 and coalesce(u.is_anonymous,false)=false and (u.banned_until is null or u.banned_until<=statement_timestamp())
 and (s.not_after is null or s.not_after>statement_timestamp()));
$$;
create function gd_private.photo_customer_valid(p_actor uuid,p_session uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select gd_private.photo_session_valid(p_actor,p_session)
 and exists(select 1 from public.profiles p where p.id=p_actor and p.role='customer')
 and not exists(select 1 from public.restaurants r where r.owner_id=p_actor);
$$;
-- p_jpeg must already be decoded and re-encoded in the trusted gateway.
-- These boundary checks do NOT prove a JPEG is well-formed or stripped of metadata.
create function gd_private.photo_put(p_actor uuid,p_session uuid,p_jpeg bytea)
returns uuid language plpgsql security definer set search_path='' as $$
declare rev uuid;
begin
 if not gd_private.photo_customer_valid(p_actor,p_session) then raise exception 'PHOTO_DENIED'; end if;
 if p_jpeg is null or octet_length(p_jpeg) not between 4 and 200000
 or substring(p_jpeg from 1 for 3)<>decode('ffd8ff','hex')
 or substring(p_jpeg from octet_length(p_jpeg)-1 for 2)<>decode('ffd9','hex') then raise exception 'PHOTO_INVALID'; end if;
 -- Serialize replace, revoke, grant and remove per customer; no stale grants.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gooddiner-photo:'||p_actor::text,0));
 delete from gd_private.customer_photo_visit_grant where customer_id=p_actor;
 insert into gd_private.customer_photo_private(customer_id,jpeg) values(p_actor,p_jpeg)
 on conflict(customer_id) do update set jpeg=excluded.jpeg,revision=gen_random_uuid(),updated_at=clock_timestamp()
 returning revision into rev;
 return rev;
end;$$;
create function gd_private.photo_remove(p_actor uuid,p_session uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not gd_private.photo_session_valid(p_actor,p_session) then raise exception 'PHOTO_DENIED'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gooddiner-photo:'||p_actor::text,0));
 delete from gd_private.customer_photo_private where customer_id=p_actor;
 return true;
end;$$;
create function gd_private.photo_grant_visit(p_actor uuid,p_session uuid,p_visit uuid,p_revision uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare rev uuid; venue uuid; owner_uid uuid; visit_time timestamptz; at_time timestamptz;
begin
 if not gd_private.photo_customer_valid(p_actor,p_session) then raise exception 'PHOTO_DENIED'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gooddiner-photo:'||p_actor::text,0));
 at_time:=clock_timestamp();
 select p.revision into rev from gd_private.customer_photo_private p where p.customer_id=p_actor;
 select v.restaurant_id,r.owner_id,v.checked_in_at into venue,owner_uid,visit_time
 from public.visits v join public.restaurants r on r.id=v.restaurant_id
 join gd_private.merchant_licenses l on l.restaurant_id=r.id
 where v.id=p_visit and v.customer_id=p_actor and v.status='confirmed'
 and v.checked_in_at<=at_time and v.checked_in_at>at_time-interval '2 hours'
 and r.verified_at is not null and r.suspended_at is null
 and l.status in ('trialing','active') and l.active_until>at_time;
 if rev is null or venue is null or p_revision is distinct from rev then raise exception 'PHOTO_DENIED'; end if;
 insert into gd_private.customer_photo_visit_grant(visit_id,customer_id,revision,restaurant_id,owner_id,granted_at,expires_at)
 values(p_visit,p_actor,rev,venue,owner_uid,at_time,visit_time+interval '2 hours')
 on conflict(visit_id) do update set revision=excluded.revision,restaurant_id=excluded.restaurant_id,owner_id=excluded.owner_id,granted_at=excluded.granted_at,expires_at=excluded.expires_at
 where gd_private.customer_photo_visit_grant.customer_id=p_actor;
 return found;
end;$$;
create function gd_private.photo_revoke_visit(p_actor uuid,p_session uuid,p_visit uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not gd_private.photo_session_valid(p_actor,p_session) then raise exception 'PHOTO_DENIED'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gooddiner-photo:'||p_actor::text,0));
 delete from gd_private.customer_photo_visit_grant where customer_id=p_actor and visit_id=p_visit;
 return true;
end;$$;
create function gd_private.photo_read_self(p_actor uuid,p_session uuid)
returns bytea language plpgsql security definer set search_path='' as $$
declare img bytea;
begin
 if not gd_private.photo_session_valid(p_actor,p_session) then raise exception 'PHOTO_DENIED'; end if;
 select jpeg into img from gd_private.customer_photo_private where customer_id=p_actor;
 return img;
end;$$;
create function gd_private.photo_read_visit(p_actor uuid,p_session uuid,p_visit uuid)
returns bytea language plpgsql security definer set search_path='' as $$
declare img bytea; at_time timestamptz:=clock_timestamp();
begin
 if not gd_private.photo_session_valid(p_actor,p_session) then return null; end if;
 select p.jpeg into img
 from gd_private.customer_photo_visit_grant g
 join gd_private.customer_photo_private p on p.revision=g.revision and p.customer_id=g.customer_id
 join public.visits v on v.id=g.visit_id and v.customer_id=g.customer_id and v.restaurant_id=g.restaurant_id
 join public.restaurants r on r.id=v.restaurant_id and r.owner_id=g.owner_id
 join gd_private.merchant_licenses l on l.restaurant_id=r.id
 where g.visit_id=p_visit and g.owner_id=p_actor
 and g.granted_at<=at_time and g.expires_at>at_time
 and v.status='confirmed' and v.checked_in_at<=at_time and v.checked_in_at>at_time-interval '2 hours'
 and r.verified_at is not null and r.suspended_at is null
 and l.status in ('trialing','active') and l.active_until>at_time;
 return img;
end;$$;
revoke all on function gd_private.photo_session_valid(uuid,uuid),gd_private.photo_customer_valid(uuid,uuid),gd_private.photo_put(uuid,uuid,bytea),gd_private.photo_remove(uuid,uuid),gd_private.photo_grant_visit(uuid,uuid,uuid,uuid),gd_private.photo_revoke_visit(uuid,uuid,uuid),gd_private.photo_read_self(uuid,uuid),gd_private.photo_read_visit(uuid,uuid,uuid) from public,anon,authenticated,service_role,gd_photo_gateway;
grant execute on function gd_private.photo_put(uuid,uuid,bytea),gd_private.photo_remove(uuid,uuid),gd_private.photo_grant_visit(uuid,uuid,uuid,uuid),gd_private.photo_revoke_visit(uuid,uuid,uuid),gd_private.photo_read_self(uuid,uuid),gd_private.photo_read_visit(uuid,uuid,uuid) to gd_photo_gateway;

-- Durable per-account budget, private and shared across sessions.
create table gd_private.customer_photo_rate (customer_id uuid primary key references auth.users(id) on delete cascade,window_start timestamptz not null,reads integer not null check(reads between 0 and 60),writes integer not null check(writes between 0 and 10));
alter table gd_private.customer_photo_rate enable row level security;
revoke all on gd_private.customer_photo_rate from public,anon,authenticated,service_role,gd_photo_gateway;
create function gd_private.photo_rate_take(p_actor uuid,p_session uuid,p_write boolean) returns boolean language plpgsql security definer set search_path='' as $rate$
declare t timestamptz:=clock_timestamp(); ok boolean;
begin
 if p_write is null or not gd_private.photo_session_valid(p_actor,p_session) then return false;end if;
 insert into gd_private.customer_photo_rate as r(customer_id,window_start,reads,writes) values(p_actor,t,case when p_write then 0 else 1 end,case when p_write then 1 else 0 end)
 on conflict(customer_id) do update set window_start=case when r.window_start<=t-interval '1 minute' then t else r.window_start end,reads=case when r.window_start<=t-interval '1 minute' then excluded.reads else r.reads+excluded.reads end,writes=case when r.window_start<=t-interval '1 minute' then excluded.writes else r.writes+excluded.writes end
 where r.window_start<=t-interval '1 minute' or (r.reads+excluded.reads<=60 and r.writes+excluded.writes<=10) returning true into ok;
 return coalesce(ok,false);
end;$rate$;
revoke all on function gd_private.photo_rate_take(uuid,uuid,boolean) from public,anon,authenticated,service_role,gd_photo_gateway;
grant execute on function gd_private.photo_rate_take(uuid,uuid,boolean) to gd_photo_gateway;

-- Separate maintenance role, no photo read capability. No scheduler activated.
create role gd_photo_maintenance nologin noinherit nobypassrls;
grant usage on schema gd_private to gd_photo_maintenance;
create function gd_private.photo_prune_expired() returns integer language plpgsql security definer set search_path='' as $prune$
declare n integer;
begin
 delete from gd_private.customer_photo_visit_grant where expires_at<=clock_timestamp();
 get diagnostics n=row_count;
 delete from gd_private.customer_photo_rate where window_start<clock_timestamp()-interval '1 day';
 return n;
end;$prune$;
revoke all on function gd_private.photo_prune_expired() from public,anon,authenticated,service_role,gd_photo_gateway;
grant execute on function gd_private.photo_prune_expired() to gd_photo_maintenance;
commit;
