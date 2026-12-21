-- Run only after applying the exact map candidate to the synthetic fixture.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() <> 'gooddiner_discovery_qa' THEN RAISE EXCEPTION 'QA database only'; END IF; END $$;
DO $$ BEGIN
 IF has_function_privilege('anon','public.marketing_directory(text)','EXECUTE') OR NOT has_function_privilege('authenticated','public.marketing_directory(text)','EXECUTE') THEN RAISE EXCEPTION 'ACL changed'; END IF;
 IF has_table_privilege('authenticated','gd_private.reward_locations','SELECT') THEN RAISE EXCEPTION 'Raw location table exposed'; END IF;
END $$;
SET ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM public.marketing_directory(''); RAISE EXCEPTION 'Unauthenticated call accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'LOGIN_RICHIESTO' THEN RAISE; END IF; END;
END $$;
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000001',false);
DO $$
DECLARE result jsonb:=public.marketing_directory(''); rec jsonb;
BEGIN
 IF jsonb_array_length(result)<>100 THEN RAISE EXCEPTION 'Limit changed'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(result) x WHERE x->>'name' IN ('QA locale 002','QA locale 003','QA locale 004')) THEN RAISE EXCEPTION 'Unpublished suspended or unverified locale leaked'; END IF;
 SELECT x INTO rec FROM jsonb_array_elements(result) x WHERE x->>'name'='QA locale 001';
 IF rec IS NULL OR rec->>'published' IS DISTINCT FROM 'true' OR rec->>'booking_available' IS DISTINCT FROM 'true' OR rec->>'latitude' IS DISTINCT FROM '45.5' OR rec->>'longitude' IS DISTINCT FROM '10.7' THEN RAISE EXCEPTION 'Public coordinates or booking status incorrect'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(result) x WHERE x ? 'address' OR x ? 'owner_id') THEN RAISE EXCEPTION 'Private data added'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(result) x WHERE x->>'name' IN ('QA locale 005','QA locale 006','QA locale 007','QA locale 008','QA locale 009') AND x->'latitude'='null'::jsonb AND x->'longitude'='null'::jsonb)<>5 THEN RAISE EXCEPTION 'Invalid or missing location not suppressed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(result) x WHERE x->>'name'='QA locale 010' AND x->>'booking_available'='false' AND x->>'latitude'='45.5') THEN RAISE EXCEPTION 'Non-bookable public venue omitted'; END IF;
 IF jsonb_array_length(public.marketing_directory('garda'))<>1 THEN RAISE EXCEPTION 'City search changed'; END IF;
END $$;
RESET ROLE;
DO $$
DECLARE old jsonb; new jsonb;
BEGIN
 SELECT payload INTO old FROM public.qa_directory_baseline;
 SELECT jsonb_agg(x - 'published' - 'latitude' - 'longitude' ORDER BY ord) INTO new FROM jsonb_array_elements(public.marketing_directory('')) WITH ORDINALITY AS a(x,ord);
 IF old IS DISTINCT FROM new THEN RAISE EXCEPTION 'Legacy directory contract changed'; END IF;
END $$;
UPDATE gd_private.marketing_public_cards SET published=false WHERE restaurant_id=md5('qa-venue-1')::uuid;
SET ROLE authenticated;
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000002',false);
DO $$ BEGIN
 IF jsonb_array_length(public.marketing_directory('Garda'))<>0 THEN RAISE EXCEPTION 'Hidden venue still returned'; END IF;
END $$;
RESET ROLE;
SELECT 'PASS: directory contract, auth, ACL, coordinates, old keys, visibility and search' AS result;
