-- Synthetic contract for exact candidate migration, after qa-compliance-transition-fixture.sql.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() <> 'gooddiner_qa' THEN RAISE EXCEPTION 'QA database only'; END IF; END $$;
CREATE FUNCTION public.qa_assert(p_ok boolean,p_label text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %',p_label;END IF;RAISE NOTICE 'PASS: %',p_label;END $$;
CREATE FUNCTION public.qa_expect_error(p_query text,p_expected text,p_label text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE msg text;
BEGIN BEGIN EXECUTE p_query;EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;END;
IF msg IS NULL OR position(p_expected in msg)=0 THEN RAISE EXCEPTION 'FAIL: %, expected %, actual %',p_label,p_expected,coalesce(msg,'no error');END IF;RAISE NOTICE 'PASS: %',p_label;END $$;
SELECT public.qa_assert((SELECT personal_reviews_enabled AND NOT rewards_enabled FROM gd_private.business_features WHERE singleton),'personal reviews preserved, rewards paused');
SELECT public.qa_assert(NOT has_function_privilege('authenticated','public.publish_guest_review(uuid,integer,text)','EXECUTE'),'legacy RPC blocked');
SELECT public.qa_assert(NOT has_function_privilege('anon','public.publish_guest_review_criteria(uuid,integer,integer,integer,text)','EXECUTE'),'anonymous RPC blocked');
SELECT public.qa_assert((SELECT rating=9 AND courtesy_score IS NULL FROM public.reviews WHERE visit_id='30000000-0000-4000-8000-000000000012'),'legacy score preserved');
SET ROLE authenticated;
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000001',false);
SELECT public.publish_guest_review_criteria('30000000-0000-4000-8000-000000000001',8,9,7,'Arrivo puntuale');
SELECT public.qa_assert((SELECT rating=8 AND courtesy_score=8 AND punctuality_score=9 AND behavior_score=7 AND status='pending' AND published_at IS NULL FROM public.reviews WHERE visit_id='30000000-0000-4000-8000-000000000001'),'criteria stored atomically, review pending');
SELECT public.qa_expect_error($q$SELECT public.publish_guest_review_criteria('30000000-0000-4000-8000-000000000002',11,9,7,'Arrivo puntuale')$q$,'RECENSIONE_NON_VALIDA','invalid score denied');
SELECT public.qa_expect_error($q$SELECT public.publish_guest_review_criteria('30000000-0000-4000-8000-000000000002',8,9,7,'unrestricted free text')$q$,'RECENSIONE_NON_VALIDA','free text denied');
SELECT public.qa_expect_error($q$SELECT public.publish_guest_review_criteria('30000000-0000-4000-8000-000000000001',8,9,7,'Arrivo puntuale')$q$,'VISITA_GIA_RECENSITA','duplicate denied');
SELECT public.qa_expect_error($q$SELECT public.publish_guest_review_criteria('30000000-0000-4000-8000-000000000006',8,9,7,'Arrivo puntuale')$q$,'VISITA_NON_VALIDA','cancelled visit denied');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000002',false);
SELECT public.qa_assert(NOT EXISTS(SELECT 1 FROM public.reviews WHERE visit_id='30000000-0000-4000-8000-000000000001'),'customer cannot read pending personal review');
SELECT public.gooddiner_venue_reviews('submit','{"visit_id":"30000000-0000-4000-8000-000000000001","rating":8,"comment":"Esperienza di prova"}');
SELECT public.qa_expect_error($q$SELECT public.gooddiner_venue_reviews('submit','{"visit_id":"30000000-0000-4000-8000-000000000001","rating":8}')$q$,'VISITA_GIA_RECENSITA','duplicate venue review denied');
SELECT public.qa_assert((public.gooddiner_venue_reviews('public','{"restaurant_id":"20000000-0000-4000-8000-000000000001"}')->>'count')::int=0,'venue public list hides pending review');
RESET ROLE;
SELECT public.qa_assert((SELECT r.blind_until=v.publish_at FROM public.reviews r JOIN gd_private.venue_reviews v USING(visit_id) WHERE r.visit_id='30000000-0000-4000-8000-000000000001'),'both deadlines match');
UPDATE public.reviews SET created_at=now()-interval '2 days' WHERE visit_id='30000000-0000-4000-8000-000000000001';
SELECT gd_private.process_review_lifecycle();
SELECT public.qa_assert((SELECT status='pending' FROM public.reviews WHERE visit_id='30000000-0000-4000-8000-000000000001'),'worker cannot promote before common deadline');
-- Simulated clock crossing, not a production clock change.
UPDATE public.reviews SET blind_until=now()-interval '1 second' WHERE visit_id='30000000-0000-4000-8000-000000000001';
UPDATE gd_private.venue_reviews SET publish_at=now()-interval '1 second' WHERE visit_id='30000000-0000-4000-8000-000000000001';
SELECT gd_private.process_review_lifecycle();
SELECT public.qa_assert((SELECT status='published' FROM public.reviews WHERE visit_id='30000000-0000-4000-8000-000000000001'),'worker promotes after simulated deadline');
SELECT public.qa_assert(NOT EXISTS(SELECT 1 FROM public.vouchers),'no review-triggered vouchers');
SELECT public.qa_assert(gd_private.dinerpass_progress('10000000-0000-4000-8000-000000000002')=1,'confirmed distinct venue counts without review');
SET ROLE authenticated;
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000003',false);
SELECT public.qa_assert(NOT EXISTS(SELECT 1 FROM public.reviews),'unrelated account sees no personal reviews');
SELECT public.qa_expect_error($q$SELECT public.publish_guest_review_criteria('30000000-0000-4000-8000-000000000002',8,9,7,'Arrivo puntuale')$q$,'VISITA_NON_VALIDA','unrelated account cannot review guest');
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000002',false);
SELECT public.qa_assert((SELECT count(*)=2 FROM public.reviews),'customer sees both published personal reviews');
SELECT public.qa_assert((public.gooddiner_venue_reviews('public','{"restaurant_id":"20000000-0000-4000-8000-000000000001"}')->>'count')::int=1,'venue review public after deadline');
RESET ROLE;
\echo 'PASS exact migration on synthetic subset; not complete Supabase clone'
