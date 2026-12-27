\set ON_ERROR_STOP on
-- Disposable PostgreSQL fixture only. No Supabase connection or real recipients.
DO $$ BEGIN
 IF current_database() <> 'gooddiner_mail_qa' THEN RAISE EXCEPTION 'QA_DATABASE_REQUIRED'; END IF;
END $$;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA auth;
CREATE SCHEMA gd_private;
CREATE TABLE auth.users(
 id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,
 is_anonymous boolean DEFAULT false,banned_until timestamptz,deleted_at timestamptz
);
CREATE TABLE public.restaurants(id uuid PRIMARY KEY,owner_id uuid REFERENCES auth.users(id),name text NOT NULL);
CREATE TABLE gd_private.bookings(
 id uuid PRIMARY KEY,restaurant_id uuid NOT NULL REFERENCES public.restaurants(id),
 customer_id uuid REFERENCES auth.users(id),source text NOT NULL,status text NOT NULL,
 starts_at timestamptz NOT NULL,party integer NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
-- Exact migration from the current PR, never a reconstructed copy.
\ir outbox-candidate.sql
CREATE FUNCTION public.qa_mail_assert(ok boolean,description text) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN
 IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',description; END IF;
 RAISE NOTICE 'PASS: %',description;
END $$;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('10000000-0000-4000-8000-000000000001','merchant@example.invalid',now()),
 ('10000000-0000-4000-8000-000000000002','customer@example.invalid',now()),
 ('10000000-0000-4000-8000-000000000003','unconfirmed@example.invalid',NULL),
 ('10000000-0000-4000-8000-000000000004','other@example.invalid',now());
INSERT INTO public.restaurants VALUES
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Fixture A'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000004','Fixture B');
SELECT public.qa_mail_assert((SELECT NOT enabled FROM gd_private.booking_email_settings WHERE singleton),'disabled by default');
SELECT public.qa_mail_assert(public.gooddiner_booking_email_claim() IS NULL,'disabled worker returns no claim');
INSERT INTO gd_private.bookings(id,restaurant_id,customer_id,source,status,starts_at,party) VALUES
 ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','online','confirmed',now()+interval '3 hours',2);
SELECT public.qa_mail_assert((SELECT count(*)=0 FROM gd_private.booking_email_outbox),'disabled booking creates no event');
SELECT public.qa_mail_assert((SELECT count(*)=2 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='gd_private' AND c.relname IN ('booking_email_settings','booking_email_outbox') AND c.relrowsecurity),'both outbox tables have RLS');
SELECT public.qa_mail_assert(NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated']) AS r(role_name) CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) AS p(priv) WHERE has_table_privilege(r.role_name,'gd_private.booking_email_outbox',p.priv) OR has_table_privilege(r.role_name,'gd_private.booking_email_settings',p.priv)),'unprivileged roles have no table grants');
SELECT public.qa_mail_assert(NOT EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated']) AS r(role_name) CROSS JOIN unnest(ARRAY['public.gooddiner_booking_email_claim()','public.gooddiner_booking_email_ack(uuid,uuid,text)','public.gooddiner_booking_email_stats()','gd_private.booking_email_enqueue()']) AS f(signature) WHERE has_function_privilege(r.role_name,f.signature,'EXECUTE')),'unprivileged roles cannot invoke mail RPCs or trigger');
SELECT public.qa_mail_assert(has_function_privilege('service_role','public.gooddiner_booking_email_claim()','EXECUTE') AND has_function_privilege('service_role','public.gooddiner_booking_email_ack(uuid,uuid,text)','EXECUTE') AND has_function_privilege('service_role','public.gooddiner_booking_email_stats()','EXECUTE'),'service role may invoke the three mail RPCs');
UPDATE gd_private.booking_email_settings SET enabled=true,enabled_at=now(),daily_limit=30 WHERE singleton;
INSERT INTO gd_private.bookings(id,restaurant_id,customer_id,source,status,starts_at,party) VALUES
 ('30000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','manual','confirmed',now()+interval '3 hours',2),
 ('30000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','online','pending',now()+interval '3 hours',2);
SELECT public.qa_mail_assert((SELECT count(*)=0 FROM gd_private.booking_email_outbox WHERE booking_id='30000000-0000-4000-8000-000000000002'),'manual booking excluded');
SELECT public.qa_mail_assert((SELECT count(*)=2 FROM gd_private.booking_email_outbox WHERE booking_id='30000000-0000-4000-8000-000000000003' AND state='queued' AND kind='pending'),'online pending creates two distinct audience events');
UPDATE gd_private.bookings SET party=party WHERE id='30000000-0000-4000-8000-000000000003';
SELECT public.qa_mail_assert((SELECT count(*)=2 FROM gd_private.booking_email_outbox WHERE booking_id='30000000-0000-4000-8000-000000000003'),'no-op update does not enqueue');
UPDATE gd_private.bookings SET party=3 WHERE id='30000000-0000-4000-8000-000000000003';
SELECT public.qa_mail_assert((SELECT count(*)=2 FROM gd_private.booking_email_outbox WHERE state='superseded') AND (SELECT count(*)=2 FROM gd_private.booking_email_outbox WHERE state='queued' AND kind='modified' AND party=3),'modification supersedes stale pending events');
UPDATE gd_private.bookings SET status='cancelled' WHERE id='30000000-0000-4000-8000-000000000003';
SELECT public.qa_mail_assert((SELECT count(*)=2 FROM gd_private.booking_email_outbox WHERE state='queued' AND kind='cancelled') AND (SELECT count(*)=4 FROM gd_private.booking_email_outbox WHERE state='superseded'),'cancellation supersedes stale modified events');
DO $$ DECLARE q jsonb; q2 jsonb; BEGIN
 q:=public.gooddiner_booking_email_claim();
 PERFORM public.qa_mail_assert(q IS NOT NULL AND q->>'kind'='cancelled' AND q->>'restaurant_id'='20000000-0000-4000-8000-000000000001' AND q->>'booking_id'='30000000-0000-4000-8000-000000000003' AND (q->>'party')::integer=3,'claim returns current booking and correct venue');
 PERFORM public.qa_mail_assert((q->>'audience'='customer' AND q->>'email'='customer@example.invalid') OR (q->>'audience'='merchant' AND q->>'email'='merchant@example.invalid'),'claim routes to correct recipient');
 PERFORM public.qa_mail_assert(NOT public.gooddiner_booking_email_ack((q->>'id')::uuid,gen_random_uuid(),'accepted'),'wrong lease cannot acknowledge');
 PERFORM public.qa_mail_assert(public.gooddiner_booking_email_ack((q->>'id')::uuid,(q->>'lease')::uuid,'accepted'),'correct lease acknowledges');
 PERFORM public.qa_mail_assert(NOT public.gooddiner_booking_email_ack((q->>'id')::uuid,(q->>'lease')::uuid,'accepted'),'ack cannot be repeated');
 q2:=public.gooddiner_booking_email_claim();
 PERFORM public.qa_mail_assert(q2 IS NOT NULL AND q2->>'id'<>q->>'id' AND q2->>'audience'<>q->>'audience','next claim is distinct audience');
 PERFORM public.qa_mail_assert(public.gooddiner_booking_email_ack((q2->>'id')::uuid,(q2->>'lease')::uuid,'uncertain'),'ambiguous delivery stored as uncertain');
 PERFORM public.qa_mail_assert(public.gooddiner_booking_email_claim() IS NULL,'ambiguous or accepted delivery is not retried');
END $$;
INSERT INTO gd_private.bookings(id,restaurant_id,customer_id,source,status,starts_at,party) VALUES
 ('30000000-0000-4000-8000-000000000004','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','online','confirmed',now()+interval '3 hours',2);
DO $$ DECLARE q jsonb; BEGIN
 q:=public.gooddiner_booking_email_claim();
 PERFORM public.qa_mail_assert(q->>'email'='merchant@example.invalid','unconfirmed customer skipped');
 PERFORM public.qa_mail_assert(public.gooddiner_booking_email_ack((q->>'id')::uuid,(q->>'lease')::uuid,'failed'),'definite failure acknowledged');
 PERFORM public.qa_mail_assert(public.gooddiner_booking_email_claim() IS NULL,'unconfirmed customer event superseded');
END $$;
INSERT INTO gd_private.bookings(id,restaurant_id,customer_id,source,status,starts_at,party) VALUES
 ('30000000-0000-4000-8000-000000000005','20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','online','confirmed',now()+interval '1 hour',2);
UPDATE auth.users SET banned_until=now()+interval '1 day' WHERE id='10000000-0000-4000-8000-000000000004';
DO $$ DECLARE q jsonb; BEGIN
 q:=public.gooddiner_booking_email_claim();
 PERFORM public.qa_mail_assert(q->>'audience'='customer' AND q->>'email'='customer@example.invalid' AND q->>'restaurant_id'='20000000-0000-4000-8000-000000000002','banned owner skipped and venue B remains correctly routed');
 PERFORM public.qa_mail_assert(public.gooddiner_booking_email_ack((q->>'id')::uuid,(q->>'lease')::uuid,'accepted'),'booking confirmation acknowledged');
 q:=public.gooddiner_booking_email_claim();
 PERFORM public.qa_mail_assert(q->>'kind'='reminder' AND q->>'audience'='customer','eligible reminder claimed once after confirmation');
 PERFORM public.qa_mail_assert(public.gooddiner_booking_email_ack((q->>'id')::uuid,(q->>'lease')::uuid,'accepted'),'reminder acknowledged');
 PERFORM public.qa_mail_assert(public.gooddiner_booking_email_claim() IS NULL,'reminder cannot be queued twice');
END $$;
SELECT public.qa_mail_assert((SELECT count(*)=1 FROM gd_private.booking_email_outbox WHERE kind='reminder' AND booking_id='30000000-0000-4000-8000-000000000005'),'unique reminder row');
-- Simulate a crashed worker. Lease is stale, never sent or re-queued.
INSERT INTO gd_private.bookings(id,restaurant_id,customer_id,source,status,starts_at,party) VALUES
 ('30000000-0000-4000-8000-000000000006','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','online','pending',now()+interval '3 hours',2);
DO $$ DECLARE q jsonb; q2 jsonb; BEGIN
 q:=public.gooddiner_booking_email_claim();
 PERFORM public.qa_mail_assert(q IS NOT NULL,'lease created for synthetic worker');
 UPDATE gd_private.booking_email_outbox SET claimed_at=now()-interval '11 minutes' WHERE id=(q->>'id')::uuid;
 q2:=public.gooddiner_booking_email_claim();
 PERFORM public.qa_mail_assert((SELECT state='uncertain' FROM gd_private.booking_email_outbox WHERE id=(q->>'id')::uuid),'expired lease becomes uncertain');
 PERFORM public.qa_mail_assert(q2 IS NOT NULL AND q2->>'id'<>q->>'id','expired lease never reclaimed');
 PERFORM public.qa_mail_assert(NOT public.gooddiner_booking_email_ack((q->>'id')::uuid,(q->>'lease')::uuid,'accepted'),'late ack on expired lease rejected');
 PERFORM public.qa_mail_assert(public.gooddiner_booking_email_ack((q2->>'id')::uuid,(q2->>'lease')::uuid,'failed'),'second event acknowledged');
END $$;
SELECT public.qa_mail_assert(NOT (public.gooddiner_booking_email_stats() ? 'email'),'aggregate stats does not include recipients');
-- Account deletion after enqueue: even a still-populated email must not be returned.
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('10000000-0000-4000-8000-000000000005','deleted-customer@example.invalid',now()),
 ('10000000-0000-4000-8000-000000000006','deleted-owner@example.invalid',now());
INSERT INTO public.restaurants VALUES
 ('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000006','Fixture C');
INSERT INTO gd_private.bookings(id,restaurant_id,customer_id,source,status,starts_at,party) VALUES
 ('30000000-0000-4000-8000-000000000008','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000005','online','confirmed',now()+interval '3 hours',2),
 ('30000000-0000-4000-8000-000000000009','20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','online','confirmed',now()+interval '3 hours',2);
UPDATE auth.users SET deleted_at=now() WHERE id IN ('10000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000006');
DO $$ DECLARE q jsonb; i integer; BEGIN
 FOR i IN 1..2 LOOP
  q:=public.gooddiner_booking_email_claim();
  PERFORM public.qa_mail_assert(q IS NOT NULL AND ((q->>'email'='merchant@example.invalid' AND q->>'audience'='merchant' AND q->>'booking_id'='30000000-0000-4000-8000-000000000008') OR (q->>'email'='customer@example.invalid' AND q->>'audience'='customer' AND q->>'booking_id'='30000000-0000-4000-8000-000000000009')),'only active counterpart remains eligible');
  PERFORM public.qa_mail_assert(public.gooddiner_booking_email_ack((q->>'id')::uuid,(q->>'lease')::uuid,'accepted'),'synthetic active counterpart acknowledged');
 END LOOP;
 PERFORM public.qa_mail_assert(public.gooddiner_booking_email_claim() IS NULL,'deleted recipients cannot be claimed');
 PERFORM public.qa_mail_assert((SELECT count(*)=2 FROM gd_private.booking_email_outbox WHERE recipient_id IN ('10000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000006') AND state='superseded' AND claimed_at IS NULL),'deleted customer and owner events superseded without claim');
END $$;
-- Reset only disposable fixture queue for two independent concurrent sessions.
-- Retire the earlier reminder fixture before truncation, so it cannot enqueue again.
UPDATE gd_private.bookings SET starts_at=now()-interval '1 hour' WHERE id='30000000-0000-4000-8000-000000000005';
TRUNCATE gd_private.booking_email_outbox;
UPDATE gd_private.booking_email_settings SET daily_limit=1 WHERE singleton;
INSERT INTO gd_private.bookings(id,restaurant_id,customer_id,source,status,starts_at,party) VALUES
 ('30000000-0000-4000-8000-000000000007','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','online','pending',now()+interval '3 hours',2);
SELECT public.qa_mail_assert((SELECT count(*)=2 FROM gd_private.booking_email_outbox WHERE state='queued'),'two independent pending events for concurrent cap test');
