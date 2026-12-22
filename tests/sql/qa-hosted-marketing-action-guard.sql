-- Run only against the isolated GoodDiner QA fixture database; never production.
DO $qa$
DECLARE uid uuid; venue uuid; result jsonb; observed text; before_count bigint; before_opens bigint;
BEGIN
 SELECT p.id,r.id INTO uid,venue FROM public.profiles p JOIN auth.users u ON u.id=p.id CROSS JOIN public.restaurants r JOIN gd_private.merchant_licenses m ON m.restaurant_id=r.id WHERE p.role='customer' AND NOT EXISTS(SELECT 1 FROM public.restaurants z WHERE z.owner_id=p.id) AND u.email_confirmed_at IS NOT NULL AND (u.email ilike '%qa%' OR u.email ilike '%test%' OR u.email ilike '%example.%') AND r.verified_at IS NOT NULL AND r.suspended_at IS NULL AND m.status IN ('trialing','active') AND m.active_until>now() AND NOT EXISTS(SELECT 1 FROM gd_private.marketing_requests q WHERE q.customer_id=p.id AND q.requested_at>now()-interval '1 hour') AND NOT EXISTS(SELECT 1 FROM gd_private.marketing_requests q WHERE q.customer_id=p.id AND q.restaurant_id=r.id AND q.visit_day=(now() at time zone 'Europe/Rome')::date) AND NOT EXISTS(SELECT 1 FROM public.visits v WHERE v.customer_id=p.id AND v.restaurant_id=r.id AND v.visited_on=(now() at time zone 'Europe/Rome')::date AND v.status='confirmed') LIMIT 1;
 IF uid IS NULL THEN RAISE EXCEPTION 'fixture missing'; END IF;
 SELECT count(*) INTO before_count FROM gd_private.marketing_requests;
 SELECT count(*) INTO before_opens FROM gd_private.marketing_opens;
 BEGIN
 PERFORM set_config('request.jwt.claim.sub',uid::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',uid,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 observed:=null;
 BEGIN PERFORM public.marketing_customer(NULL,venue); EXCEPTION WHEN OTHERS THEN observed:=SQLERRM; END;
 IF observed IS DISTINCT FROM 'AZIONE_NON_VALIDA' THEN RAISE EXCEPTION 'QA NULL action observed %',observed; END IF;
 observed:=null;
 BEGIN PERFORM public.marketing_customer('qa-unknown-action',venue); EXCEPTION WHEN OTHERS THEN observed:=SQLERRM; END;
 IF observed IS DISTINCT FROM 'AZIONE_NON_VALIDA' THEN RAISE EXCEPTION 'QA unknown action observed %',observed; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM gd_private.marketing_requests) IS DISTINCT FROM before_count THEN RAISE EXCEPTION 'QA invalid actions mutated requests'; END IF;
 SET LOCAL ROLE authenticated;
 result:=public.marketing_customer('info',venue);
 IF result->>'status' IS DISTINCT FROM 'none' THEN RAISE EXCEPTION 'QA info failed'; END IF;
 result:=public.marketing_customer('request',venue);
 IF result->>'status' IS DISTINCT FROM 'pending' THEN RAISE EXCEPTION 'QA request failed'; END IF;
 RESET ROLE;
 IF NOT EXISTS(SELECT 1 FROM gd_private.marketing_requests q WHERE q.customer_id=uid AND q.restaurant_id=venue AND q.status='pending') THEN RAISE EXCEPTION 'QA valid request not stored'; END IF;
 RAISE EXCEPTION USING ERRCODE='PZ010',MESSAGE='rollback';
 EXCEPTION WHEN SQLSTATE 'PZ010' THEN NULL; END;
 IF (SELECT count(*) FROM gd_private.marketing_requests) IS DISTINCT FROM before_count OR (SELECT count(*) FROM gd_private.marketing_opens) IS DISTINCT FROM before_opens THEN RAISE EXCEPTION 'rollback mismatch'; END IF;
END $qa$;
SELECT 'QA_MARKETING_ACTION_GUARD_PASS' AS result;
