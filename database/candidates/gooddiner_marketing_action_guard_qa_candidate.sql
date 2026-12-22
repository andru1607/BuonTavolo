-- Guard the existing Marketing Kit request dispatcher against SQL NULL.
-- Apply only after checking the exact target environment and previous function.
DO $guard$
DECLARE
  definition text;
  previous_guard constant text := 'if p_action<>''request'' then raise exception ''AZIONE_NON_VALIDA'';end if;';
  next_guard constant text := 'if p_action is distinct from ''request'' then raise exception ''AZIONE_NON_VALIDA'';end if;';
  fn constant regprocedure := 'public.marketing_customer(text,uuid)'::regprocedure;
BEGIN
  SELECT pg_get_functiondef(fn) INTO definition;
  IF position(next_guard IN definition)=0 THEN
    IF position(previous_guard IN definition)=0 OR
       length(definition)-length(replace(definition,previous_guard,''))<>length(previous_guard) THEN
      RAISE EXCEPTION 'MARKETING_ACTION_GUARD_SCHEMA_MISMATCH';
    END IF;
    EXECUTE replace(definition,previous_guard,next_guard);
  END IF;
  IF position(next_guard IN pg_get_functiondef(fn))=0
     OR has_function_privilege('anon',fn,'execute')
     OR NOT has_function_privilege('authenticated',fn,'execute')
     OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid=fn AND prosecdef AND 'search_path=""'=ANY(proconfig)) THEN
    RAISE EXCEPTION 'MARKETING_ACTION_GUARD_POSTCHECK_FAILED';
  END IF;
END $guard$;
