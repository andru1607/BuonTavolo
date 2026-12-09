-- QA ONLY — NOT a migration, requires a complete synthetic schema with matching function definitions.
-- No data changes; exactly nine existing operational functions, twelve expiry predicates.
-- Does not change licenses, owner/verification/suspension conditions, incentives, or admin routines.
-- Do not execute against Supabase production. Independent E2E tests for all seven additional functions required.
\set ON_ERROR_STOP on
BEGIN;
DO $qa$
DECLARE p record; oid_ regprocedure; old_def text; new_def text; actual_count integer;
BEGIN
 IF current_database() <> 'gooddiner_qa' THEN RAISE EXCEPTION 'QA database only'; END IF;
 FOR p IN SELECT * FROM (VALUES
  ('gd_private.assert_merchant_access(uuid,uuid)','0bade3a9b48c0eb5c3051ac7eba22614',1,'m.status in (''trialing'',''active'') and m.active_until>now()','m.status in (''trialing'',''active'')'),
  ('gd_private.booking_action(text,jsonb)','94a668c969334f4627cbb013a4e4fa01',3,'l.status in (''trialing'',''active'') and l.active_until>now()','l.status in (''trialing'',''active'')'),
  ('gd_private.booking_schedule(text,jsonb)','ee35b3dcbff27ef61279976cd8c95ec4',1,'l.status in (''trialing'',''active'') and l.active_until>now()','l.status in (''trialing'',''active'')'),
  ('gd_private.manager_insights(text,jsonb)','b6f37208e8cb1d9b987592916655aff3',1,'l.status in (''active'',''trialing'') and l.active_until>now()','l.status in (''active'',''trialing'')'),
  ('gd_private.reward_action(text,jsonb)','73d1d3bb4c19a4d7c3af3eecc9b14fba',2,'l.status in (''trialing'',''active'') and l.active_until>now()','l.status in (''trialing'',''active'')'),
  ('gd_private.reward_map(text,jsonb)','ac070fb2181df06665ea5508babde4ac',1,'l.status in (''trialing'',''active'') and l.active_until>now()','l.status in (''trialing'',''active'')'),
  ('public.get_my_merchant_license(uuid)','1a7007ca3797cb916e79ef6cf278dbe0',1,'m.status in (''trialing'',''active'') and m.active_until>now()','m.status in (''trialing'',''active'')'),
  ('public.gooddiner_venue_page(uuid,text,jsonb)','8f6512fea59f91b0d0ce267882cdc86f',1,'l.status in (''trialing'',''active'') and l.active_until>now()','l.status in (''trialing'',''active'')'),
  ('public.marketing_directory(text)','79964f9bd8257fe4b89ecd45e3c685bf',1,'l.status in (''trialing'',''active'') and l.active_until>now()','l.status in (''trialing'',''active'')')
 ) AS v(signature,fingerprint,expected_count,before_text,after_text)
 LOOP
  oid_:=to_regprocedure(p.signature);
  IF oid_ IS NULL THEN RAISE EXCEPTION 'Missing function %',p.signature; END IF;
  old_def:=pg_get_functiondef(oid_);
  IF md5(old_def)<>p.fingerprint THEN RAISE EXCEPTION 'Function drift %',p.signature; END IF;
  actual_count:=(length(old_def)-length(replace(old_def,p.before_text,'')))/length(p.before_text);
  IF actual_count<>p.expected_count THEN RAISE EXCEPTION 'Unexpected expiry predicates %',p.signature; END IF;
  new_def:=replace(old_def,p.before_text,p.after_text);
  IF position('verified_at is not null' in new_def)=0 OR position('suspended_at is null' in new_def)=0 THEN
    RAISE EXCEPTION 'Venue guard missing %',p.signature;
  END IF;
  EXECUTE new_def;
  RAISE NOTICE 'Candidate patched % (% predicates)',p.signature,actual_count;
 END LOOP;
END $qa$;
-- Intentionally rollback: only tests compilation on a fully matching isolated schema.
ROLLBACK;
