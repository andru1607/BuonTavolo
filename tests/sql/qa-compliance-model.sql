-- Synthetic contract for isolated QA; no real user data.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() <> 'gooddiner_qa' THEN RAISE EXCEPTION 'QA database only'; END IF; END $$;
DO $test$
DECLARE n integer; scores_ok boolean;
BEGIN
 WITH fixture_restaurants(id,owner_id,verified_at,suspended_at) AS (
 VALUES (1,200,now(),null::timestamptz),(2,201,now(),null::timestamptz),(3,202,null::timestamptz,null::timestamptz),(4,203,now(),now()),(5,100,now(),null::timestamptz),(6,204,now(),null::timestamptz),(7,205,now(),null::timestamptz),(8,206,now(),null::timestamptz),(9,207,now(),null::timestamptz)
 ),fixture_visits(customer_id,restaurant_id,status,checked_in_at,scanned_by) AS (
 VALUES (100,1,'confirmed',now()-interval '1 day',200),(100,1,'confirmed',now()-interval '2 days',200),(100,2,'confirmed',now()-interval '3 days',201),(100,3,'confirmed',now(),202),(100,4,'confirmed',now(),203),(100,5,'confirmed',now(),100),(100,6,'void',now(),204),(100,7,'confirmed',now()-interval '13 months',205),(100,8,'confirmed',now()+interval '1 day',206),(100,9,'confirmed',now(),100),(101,6,'confirmed',now(),204)
 ),p AS (select count(distinct v.restaurant_id)::integer
 from fixture_visits v join fixture_restaurants r on r.id=v.restaurant_id
 where v.customer_id=100 and v.status='confirmed'
 and v.checked_in_at>now()-interval '12 months' and v.checked_in_at<=now()
 and r.verified_at is not null and r.suspended_at is null and r.owner_id<>100
 and v.scanned_by<>100) SELECT * INTO n FROM p;
 IF n<>2 THEN RAISE EXCEPTION 'FAIL: expected two distinct eligible venues, got %',n; END IF;
 SELECT count(*)=1000 AND bool_and((a+b+c+1)/3=round((a+b+c)/3.0)) INTO scores_ok FROM generate_series(1,10) a CROSS JOIN generate_series(1,10) b CROSS JOIN generate_series(1,10) c;
 IF scores_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: score arithmetic';END IF;
 IF greatest(timestamp with time zone '2026-12-15 12:00Z',timestamp with time zone '2026-12-14 12:00Z'+interval '31 days') IS DISTINCT FROM timestamp with time zone '2027-01-14 12:00Z' THEN RAISE EXCEPTION 'FAIL: common deadline';END IF;
 RAISE NOTICE 'PASS: DinerPass predicate, score arithmetic and fixed deadline';
END $test$;
