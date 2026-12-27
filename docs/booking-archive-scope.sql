-- Merchant list scopes partition bookings by scheduled start time. No status or retention changes.
DO $archive$
DECLARE d text; n text;
BEGIN
 SELECT pg_get_functiondef('gd_private.booking_action(text,jsonb)'::regprocedure) INTO d;
 IF position('page_scope not in (''all'',''active'',''history'')' in d)=0 OR position('and (page_scope=''all'' or (page_scope=''active'' and x.status in (''pending'',''confirmed'')) or (page_scope=''history'' and x.status not in (''pending'',''confirmed'')))' in d)=0 THEN RAISE EXCEPTION 'Unexpected booking baseline'; END IF;
 n:=replace(d,'page_scope not in (''all'',''active'',''history'')','page_scope not in (''all'',''active'',''history'',''service'',''archive'') or (mode<>''merchant'' and page_scope in (''service'',''archive''))');
 n:=replace(n,'and (page_scope=''all'' or (page_scope=''active'' and x.status in (''pending'',''confirmed'')) or (page_scope=''history'' and x.status not in (''pending'',''confirmed'')))','and (page_scope=''all'' or (page_scope=''active'' and x.status in (''pending'',''confirmed'')) or (page_scope=''history'' and x.status not in (''pending'',''confirmed'')) or (mode=''merchant'' and page_scope=''service'' and x.starts_at>now()-interval ''24 hours'') or (mode=''merchant'' and page_scope=''archive'' and x.starts_at<=now()-interval ''24 hours''))');
 IF n=d THEN RAISE EXCEPTION 'No changes'; END IF;
 EXECUTE n;
 IF has_function_privilege('anon','gd_private.booking_action(text,jsonb)','EXECUTE') OR has_function_privilege('anon','public.gooddiner_bookings(text,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected anonymous execute'; END IF;
END $archive$;
