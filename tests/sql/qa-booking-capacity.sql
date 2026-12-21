\set ON_ERROR_STOP on
-- Metadata-only snapshot from GoodDiner; test data and schema are synthetic.
DO $$ BEGIN IF current_database()<>'gooddiner_booking_qa' THEN RAISE EXCEPTION 'QA_DATABASE_REQUIRED'; END IF; END $$;
CREATE SCHEMA gd_private;
CREATE TABLE public.restaurants(id uuid PRIMARY KEY, owner_id uuid NOT NULL);
CREATE TABLE gd_private.booking_settings(restaurant_id uuid PRIMARY KEY REFERENCES public.restaurants(id), enabled boolean NOT NULL, online_paused boolean NOT NULL, capacity integer NOT NULL, duration_minutes integer NOT NULL, max_party integer NOT NULL, service_windows jsonb NOT NULL);
CREATE TABLE gd_private.booking_day_overrides(restaurant_id uuid,day date,closed boolean NOT NULL DEFAULT false,blocked_covers integer NOT NULL DEFAULT 0,PRIMARY KEY(restaurant_id,day));
CREATE TABLE gd_private.bookings(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),customer_id uuid,source text NOT NULL DEFAULT 'online',status text NOT NULL DEFAULT 'pending',starts_at timestamptz NOT NULL,party integer NOT NULL CHECK(party BETWEEN 1 AND 30),seating_minutes integer NOT NULL DEFAULT 90,arrived_at timestamptz);
CREATE TABLE gd_private.booking_notifications(recipient_id uuid,booking_id uuid REFERENCES gd_private.bookings(id),kind text);
CREATE OR REPLACE FUNCTION gd_private.booking_remaining(p_venue uuid, p_start timestamp with time zone, p_exclude uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare s gd_private.booking_settings%rowtype; local_start timestamp; local_end timestamp; d date; blocked integer; peak integer; duration integer;
begin
 select * into s from gd_private.booking_settings where restaurant_id=p_venue;
 if not found or not s.enabled or s.capacity=0 then return 0; end if;
 duration:=coalesce((select seating_minutes from gd_private.bookings where id=p_exclude),s.duration_minutes);
 local_start:=p_start at time zone 'Europe/Rome';local_end:=(p_start+make_interval(mins=>duration)) at time zone 'Europe/Rome';d:=local_start::date;
 if local_end::date<>d or extract(minute from local_start)::integer%30<>0 or extract(second from local_start)<>0 then return 0; end if;
 if not exists(select 1 from jsonb_array_elements(s.service_windows) w where (w->>'day')::integer=extract(isodow from d)::integer and local_start::time >= (w->>'from')::time and local_end::time <= (w->>'to')::time) then return 0; end if;
 if exists(select 1 from gd_private.booking_day_overrides x where x.restaurant_id=p_venue and x.day=d and x.closed) then return 0; end if;
 select coalesce((select blocked_covers from gd_private.booking_day_overrides where restaurant_id=p_venue and day=d),0) into blocked;
 select coalesce(max(used),0)::integer into peak from (
  select coalesce(sum(b.party),0) as used from generate_series(p_start,p_start+make_interval(mins=>duration)-interval '30 minutes',interval '30 minutes') slot
  left join gd_private.bookings b on b.restaurant_id=p_venue and b.id is distinct from p_exclude
  and (b.status='confirmed' or (b.status='pending' and b.starts_at>now()))
  and b.starts_at<slot+interval '30 minutes' and b.starts_at+make_interval(mins=>b.seating_minutes)>slot group by slot
 ) q;
 return greatest(0,s.capacity-blocked-peak);
end $function$;

CREATE OR REPLACE FUNCTION gd_private.booking_capacity_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s gd_private.booking_settings%rowtype;
begin
 -- Mandatory confirmation policy for new online bookings; manual entries unchanged.
 if tg_op='INSERT' and new.source='online' then
  new.status:=case when new.party<=8 then 'confirmed' else 'pending' end;
 end if;
 if tg_op='INSERT' or (new.status='confirmed' and old.status='pending') or (new.status in ('pending','confirmed') and (new.starts_at is distinct from old.starts_at or new.party is distinct from old.party)) then
 select * into s from gd_private.booking_settings where restaurant_id=new.restaurant_id for update;
 if tg_op='INSERT' and new.source='online' and s.online_paused then raise exception 'BOOKING_UNAVAILABLE';end if;
 if not found or new.party>s.max_party or gd_private.booking_remaining(new.restaurant_id,new.starts_at,new.id)<new.party then raise exception 'BOOKING_SLOT_FULL';end if;
 if tg_op='INSERT' then new.seating_minutes:=s.duration_minutes;end if;
 end if;return new;
end $function$;

CREATE OR REPLACE FUNCTION gd_private.booking_notice_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare owner uuid; k text;
begin
 if tg_op='UPDATE' and (old.starts_at is distinct from new.starts_at or old.party is distinct from new.party) then k:='modified';
 elsif tg_op='UPDATE' and old.status=new.status then return new;
 else k:=new.status;end if;
 select owner_id into owner from public.restaurants where id=new.restaurant_id;
 if k<>'pending' and new.customer_id is not null then insert into gd_private.booking_notifications(recipient_id,booking_id,kind) values(new.customer_id,new.id,k);end if;
 if (k in ('pending','cancelled','expired','modified') or (tg_op='INSERT' and new.source='online' and k='confirmed')) and owner is not null then insert into gd_private.booking_notifications(recipient_id,booking_id,kind) values(owner,new.id,k);end if;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION gd_private.room_arrival_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if old.arrived_at is not null and new.status in ('no_show','cancelled','rejected','expired') and new.status is distinct from old.status then raise exception 'ROOM_ALREADY_ARRIVED';end if;
 return new;
end $function$;

DO $$ BEGIN
 IF md5(pg_get_functiondef('gd_private.booking_remaining(uuid,timestamptz,uuid)'::regprocedure)) <> '570376ffb0bfb3699ba6906bf3d87108' THEN RAISE EXCEPTION 'FINGERPRINT_MISMATCH_booking_remaining'; END IF;
 IF md5(pg_get_functiondef('gd_private.booking_capacity_guard()'::regprocedure)) <> '3b472ba6487f8ecf6d2675b241862a9d' THEN RAISE EXCEPTION 'FINGERPRINT_MISMATCH_booking_capacity_guard'; END IF;
 IF md5(pg_get_functiondef('gd_private.booking_notice_trigger()'::regprocedure)) <> '913ab07c2fffd0255f2628c9aa3ee497' THEN RAISE EXCEPTION 'FINGERPRINT_MISMATCH_booking_notice_trigger'; END IF;
 IF md5(pg_get_functiondef('gd_private.room_arrival_guard()'::regprocedure)) <> '4c93b39ade21be20b261b147c94603df' THEN RAISE EXCEPTION 'FINGERPRINT_MISMATCH_room_arrival_guard'; END IF;
END $$;
CREATE TRIGGER gd_booking_capacity_guard BEFORE INSERT OR UPDATE OF status,starts_at,party ON gd_private.bookings FOR EACH ROW EXECUTE FUNCTION gd_private.booking_capacity_guard();
CREATE TRIGGER gd_booking_notice_trigger AFTER INSERT OR UPDATE OF status,starts_at,party ON gd_private.bookings FOR EACH ROW EXECUTE FUNCTION gd_private.booking_notice_trigger();
CREATE TRIGGER gd_room_arrival_guard BEFORE UPDATE OF status ON gd_private.bookings FOR EACH ROW EXECUTE FUNCTION gd_private.room_arrival_guard();
CREATE FUNCTION public.qa_assert(ok boolean,description text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',description;END IF;
 RAISE NOTICE 'PASS: %',description;
END $$;
CREATE FUNCTION public.qa_start(d integer DEFAULT 1,h integer DEFAULT 12) RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT (((now() at time zone 'Europe/Rome')::date+d)+make_time(h,0,0)) at time zone 'Europe/Rome' $$;
INSERT INTO public.restaurants SELECT md5('qa-venue-'||n)::uuid,md5('qa-owner-'||n)::uuid FROM generate_series(1,3) n;
INSERT INTO gd_private.booking_settings SELECT id,true,false,10,90,30,(SELECT jsonb_agg(jsonb_build_object('day',d,'from','12:00','to','22:00')) FROM generate_series(1,7) d) FROM public.restaurants;
-- Three independent bookings at distinct venues or times.
INSERT INTO gd_private.bookings(id,restaurant_id,customer_id,starts_at,party) VALUES
 (md5('qa-one')::uuid,md5('qa-venue-1')::uuid,md5('qa-customer-1')::uuid,public.qa_start(),1),
 (md5('qa-eight')::uuid,md5('qa-venue-2')::uuid,md5('qa-customer-2')::uuid,public.qa_start(),8),
 (md5('qa-nine')::uuid,md5('qa-venue-3')::uuid,md5('qa-customer-3')::uuid,public.qa_start(),9);
SELECT public.qa_assert((SELECT status='confirmed' AND seating_minutes=90 FROM gd_private.bookings WHERE id=md5('qa-one')::uuid),'1 guest confirmed with configured seating duration');
SELECT public.qa_assert((SELECT status='confirmed' FROM gd_private.bookings WHERE id=md5('qa-eight')::uuid),'8 guests confirmed');
SELECT public.qa_assert((SELECT status='pending' FROM gd_private.bookings WHERE id=md5('qa-nine')::uuid),'9 guests pending');
SELECT public.qa_assert(gd_private.booking_remaining(md5('qa-venue-3')::uuid,public.qa_start())=1,'pending party reserves capacity');
SELECT public.qa_assert(gd_private.booking_remaining(md5('qa-venue-2')::uuid,public.qa_start()+interval '30 minutes')=2,'overlap reserves capacity across half-hour slots');
SELECT public.qa_assert(gd_private.booking_remaining(md5('qa-venue-2')::uuid,public.qa_start()+interval '90 minutes')=10,'nonoverlap releases capacity');
SELECT public.qa_assert(gd_private.booking_remaining(md5('qa-venue-2')::uuid,public.qa_start()+interval '5 minutes')=0,'misaligned time rejected');
SELECT public.qa_assert(gd_private.booking_remaining(md5('qa-venue-2')::uuid,public.qa_start(1,21))=0,'service must finish before closing');
SELECT public.qa_assert((SELECT count(*)=2 FROM gd_private.booking_notifications WHERE booking_id=md5('qa-eight')::uuid AND kind='confirmed'),'confirmed booking notifies customer and owner');
SELECT public.qa_assert((SELECT count(*)=1 FROM gd_private.booking_notifications WHERE booking_id=md5('qa-nine')::uuid AND recipient_id=md5('qa-owner-3')::uuid AND kind='pending'),'pending notice belongs to correct merchant');
DO $$ BEGIN
 BEGIN
  UPDATE gd_private.bookings SET party=11 WHERE id=md5('qa-eight')::uuid;
  RAISE EXCEPTION 'EXPECTED_REJECTION';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'BOOKING_SLOT_FULL' THEN RAISE;END IF;END;
END $$;
SELECT public.qa_assert((SELECT party=8 FROM gd_private.bookings WHERE id=md5('qa-eight')::uuid),'failed modification preserves previous party');
UPDATE gd_private.bookings SET starts_at=public.qa_start(1,14) WHERE id=md5('qa-eight')::uuid;
SELECT public.qa_assert(gd_private.booking_remaining(md5('qa-venue-2')::uuid,public.qa_start())=10,'valid reschedule releases old slot');
SELECT public.qa_assert((SELECT count(*)=2 FROM gd_private.booking_notifications WHERE booking_id=md5('qa-eight')::uuid AND kind='modified'),'modification notices reach correct participants');
UPDATE gd_private.bookings SET status='cancelled' WHERE id=md5('qa-nine')::uuid;
SELECT public.qa_assert(gd_private.booking_remaining(md5('qa-venue-3')::uuid,public.qa_start())=10,'cancellation restores capacity');
UPDATE gd_private.bookings SET arrived_at=now() WHERE id=md5('qa-one')::uuid;
DO $$ BEGIN
 BEGIN
  UPDATE gd_private.bookings SET status='no_show' WHERE id=md5('qa-one')::uuid;
  RAISE EXCEPTION 'EXPECTED_REJECTION';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'ROOM_ALREADY_ARRIVED' THEN RAISE;END IF;END;
END $$;
SELECT public.qa_assert((SELECT status='confirmed' FROM gd_private.bookings WHERE id=md5('qa-one')::uuid),'arrived guest cannot become no-show');
UPDATE gd_private.booking_settings SET online_paused=true WHERE restaurant_id=md5('qa-venue-3')::uuid;
DO $$ BEGIN
 BEGIN
  INSERT INTO gd_private.bookings(restaurant_id,customer_id,starts_at,party) VALUES(md5('qa-venue-3')::uuid,md5('qa-customer-4')::uuid,public.qa_start(1,14),1);
  RAISE EXCEPTION 'EXPECTED_REJECTION';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'BOOKING_UNAVAILABLE' THEN RAISE;END IF;END;
END $$;
SELECT public.qa_assert((SELECT count(*)=1 FROM gd_private.bookings WHERE restaurant_id=md5('qa-venue-3')::uuid),'paused venue rejects new booking');
UPDATE gd_private.booking_settings SET online_paused=false WHERE restaurant_id=md5('qa-venue-3')::uuid;
INSERT INTO gd_private.booking_day_overrides VALUES(md5('qa-venue-3')::uuid,(public.qa_start(2) at time zone 'Europe/Rome')::date,true,0),(md5('qa-venue-3')::uuid,(public.qa_start(3) at time zone 'Europe/Rome')::date,false,4);
SELECT public.qa_assert(gd_private.booking_remaining(md5('qa-venue-3')::uuid,public.qa_start(2))=0,'closed override rejects availability');
SELECT public.qa_assert(gd_private.booking_remaining(md5('qa-venue-3')::uuid,public.qa_start(3))=6,'blocked covers reduce available capacity');
-- Two sessions compete for a new slot (capacity 10; each asks 6).
SELECT public.qa_assert(gd_private.booking_remaining(md5('qa-venue-3')::uuid,public.qa_start(4))=10,'concurrent fixture starts empty');

-- Burst and duplicate tests run in independent sessions after this fixture.
