-- Draft migration: GoodDiner transactional booking email, deliberately disabled.
-- Apply only after reviewing and verifying in isolated staging. No changes to Auth SMTP.
-- No scheduler or transport is installed by this candidate. Existing settings are preserved.
begin;
create table if not exists gd_private.booking_email_settings(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 enabled_at timestamptz,
 daily_limit integer not null default 30 check(daily_limit between 1 and 100),
 check(not enabled or enabled_at is not null)
);
insert into gd_private.booking_email_settings(singleton) values(true) on conflict do nothing;
create table if not exists gd_private.booking_email_outbox(
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null references gd_private.bookings(id) on delete cascade,
 recipient_id uuid not null references auth.users(id) on delete cascade,
 audience text not null check(audience in ('customer','merchant')),
 kind text not null check(kind in ('pending','confirmed','modified','cancelled','rejected','expired','reminder')),
 booking_status text not null,
 starts_at timestamptz not null,
 party integer not null check(party between 1 and 30),
 state text not null default 'queued' check(state in ('queued','sending','accepted','failed','uncertain','superseded')),
 created_at timestamptz not null default now(),
 claimed_at timestamptz,
 finished_at timestamptz,
 lease uuid,
 check(kind<>'reminder' or audience='customer')
);
create unique index if not exists gd_booking_email_reminder_once on gd_private.booking_email_outbox(booking_id,recipient_id,starts_at) where kind='reminder';
create index if not exists gd_booking_email_queue_idx on gd_private.booking_email_outbox(state,created_at);
create index if not exists gd_booking_email_booking_idx on gd_private.booking_email_outbox(booking_id);
alter table gd_private.booking_email_settings enable row level security;
alter table gd_private.booking_email_outbox enable row level security;
revoke all on gd_private.booking_email_settings,gd_private.booking_email_outbox from public,anon,authenticated;

create or replace function gd_private.booking_email_enqueue() returns trigger
language plpgsql security definer set search_path='' as $$
declare k text; owner uuid; allowed boolean;
begin
 select enabled into allowed from gd_private.booking_email_settings where singleton;
 if not coalesce(allowed,false) or new.source<>'online' or new.customer_id is null then return new; end if;
 if tg_op='UPDATE' then
   if old.status is not distinct from new.status and old.starts_at is not distinct from new.starts_at and old.party is not distinct from new.party then return new;end if;
   if old.status is distinct from new.status then k:=new.status;
   else k:='modified';end if;
   update gd_private.booking_email_outbox set state='superseded',finished_at=now()
    where booking_id=new.id and state='queued';
 else k:=new.status;end if;
 if new.starts_at<=now() or k not in ('pending','confirmed','modified','cancelled','rejected','expired') or (k='modified' and new.status not in ('pending','confirmed')) then return new; end if;
 select owner_id into owner from public.restaurants where id=new.restaurant_id;
 insert into gd_private.booking_email_outbox(booking_id,recipient_id,audience,kind,booking_status,starts_at,party)
 values(new.id,new.customer_id,'customer',k,new.status,new.starts_at,new.party);
 if owner is not null and owner<>new.customer_id and (tg_op='INSERT' or k in ('modified','cancelled','pending')) then
  insert into gd_private.booking_email_outbox(booking_id,recipient_id,audience,kind,booking_status,starts_at,party)
  values(new.id,owner,'merchant',k,new.status,new.starts_at,new.party);
 end if;
 return new;
end $$;
revoke all on function gd_private.booking_email_enqueue() from public,anon,authenticated;
drop trigger if exists gd_booking_email_enqueue on gd_private.bookings;
create trigger gd_booking_email_enqueue after insert or update of status,starts_at,party on gd_private.bookings
for each row execute function gd_private.booking_email_enqueue();

-- Claim one event, with a global daily budget and an exclusive lease.
-- Unknown delivery outcome is never blindly retried: SMTP cannot provide exactly-once delivery.
create or replace function public.gooddiner_booking_email_claim() returns jsonb
language plpgsql security definer set search_path='' as $$
declare cfg gd_private.booking_email_settings%rowtype; q gd_private.booking_email_outbox%rowtype; result jsonb;
begin
 perform pg_catalog.pg_advisory_xact_lock(981774,1);
 select * into cfg from gd_private.booking_email_settings where singleton;
 if not coalesce(cfg.enabled,false) then return null;end if;
 update gd_private.booking_email_outbox set state='uncertain',finished_at=now()
 where state='sending' and claimed_at<now()-interval '10 minutes';
 update gd_private.booking_email_outbox set state='superseded',finished_at=now() where state='queued' and created_at<now()-interval '24 hours';
 delete from gd_private.booking_email_outbox where state not in ('queued','sending') and finished_at<now()-interval '30 days';
 if (select count(*) from gd_private.booking_email_outbox where claimed_at>=date_trunc('day',now() at time zone 'Europe/Rome') at time zone 'Europe/Rome')>=cfg.daily_limit then return null;end if;
 insert into gd_private.booking_email_outbox(booking_id,recipient_id,audience,kind,booking_status,starts_at,party)
 select b.id,b.customer_id,'customer','reminder',b.status,b.starts_at,b.party
 from gd_private.bookings b where b.source='online' and b.customer_id is not null
 and b.status='confirmed' and b.created_at>=cfg.enabled_at
 and b.starts_at>now()+interval '15 minutes' and b.starts_at<=now()+interval '2 hours'
 on conflict do nothing;
 update gd_private.booking_email_outbox o set state='superseded',finished_at=now()
 where o.state='queued' and not exists(
 select 1 from gd_private.bookings b join public.restaurants r on r.id=b.restaurant_id
 join auth.users u on u.id=o.recipient_id
 where b.id=o.booking_id and b.status=o.booking_status and b.starts_at=o.starts_at and b.party=o.party
 and b.starts_at>now() and (o.kind<>'reminder' or b.starts_at>now()+interval '15 minutes')
 and u.email_confirmed_at is not null and u.email is not null and not coalesce(u.is_anonymous,false)
 and u.deleted_at is null
 and (u.banned_until is null or u.banned_until<=now())
 and ((o.audience='customer' and b.customer_id=o.recipient_id) or (o.audience='merchant' and r.owner_id=o.recipient_id))
 );
 select * into q from gd_private.booking_email_outbox where state='queued'
 order by case when kind='reminder' then 1 else 0 end,created_at,id limit 1 for update skip locked;
 if not found then return null;end if;
 update gd_private.booking_email_outbox set state='sending',lease=gen_random_uuid(),claimed_at=now() where id=q.id returning * into q;
 select jsonb_build_object('id',q.id,'lease',q.lease,'audience',q.audience,'kind',q.kind,'booking_status',q.booking_status,
  'starts_at',q.starts_at,'party',q.party,'booking_id',b.id,'restaurant_id',b.restaurant_id,'restaurant',r.name,'email',u.email)
 into result from gd_private.bookings b join public.restaurants r on r.id=b.restaurant_id join auth.users u on u.id=q.recipient_id where b.id=q.booking_id;
 return result;
end $$;
revoke all on function public.gooddiner_booking_email_claim() from public,anon,authenticated;
grant execute on function public.gooddiner_booking_email_claim() to service_role;

create or replace function public.gooddiner_booking_email_ack(p_id uuid,p_lease uuid,p_result text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if p_result is null or p_result not in ('accepted','failed','uncertain') then raise exception 'INVALID_MAIL_RESULT';end if;
 update gd_private.booking_email_outbox set state=p_result,finished_at=now() where id=p_id and lease=p_lease and state='sending';
 return found;
end $$;
revoke all on function public.gooddiner_booking_email_ack(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.gooddiner_booking_email_ack(uuid,uuid,text) to service_role;

create or replace function public.gooddiner_booking_email_stats() returns jsonb
language sql stable security definer set search_path='' as $$
select jsonb_build_object('enabled',(select enabled from gd_private.booking_email_settings where singleton),'counts',
 coalesce((select jsonb_object_agg(state,n) from (select state,count(*) n from gd_private.booking_email_outbox group by state) s),'{}'::jsonb));
$$;
revoke all on function public.gooddiner_booking_email_stats() from public,anon,authenticated;
grant execute on function public.gooddiner_booking_email_stats() to service_role;
commit;
