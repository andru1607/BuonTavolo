-- Hosted QA only. Probe all currently authenticated SECURITY DEFINER public RPCs
-- as the actual authenticated SQL role, without a JWT subject. Test arguments are typed NULL.
-- This is a missing-identity gate test, not full business-flow authorization or HTTP.
begin;
do $guard$
begin
 if to_regclass('gd_qa.browser_test_lease') is null then raise exception 'QA_ONLY';end if;
 if exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) then raise exception 'QA_BROWSER_BUSY';end if;
end $guard$;
select set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claims','{}',true);
set local role authenticated;
do $test$
declare f record; call_args text; answer jsonb; msg text; n int:=0; denied int:=0; empty_count int:=0;
begin
 for f in select p.oid,p.proname,oidvectortypes(p.proargtypes) as types from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and has_function_privilege('authenticated',p.oid,'execute') order by p.proname loop
  n:=n+1;
  select coalesce(string_agg('NULL::'||btrim(t),','),'') into call_args from unnest(string_to_array(f.types,',')) t where btrim(t)<>'';
  answer:=null;msg:=null;
  begin
   execute format('select coalesce(jsonb_agg(to_jsonb(z)),''[]''::jsonb) from public.%I(%s) z',f.proname,call_args) into answer;
   raise exception 'QA_ROLLBACK_PROBE';
  exception when others then msg:=sqlerrm;end;
  if msg='QA_ROLLBACK_PROBE' then
   if not (case f.proname when 'my_booking_reputation_accesses' then answer='[[]]'::jsonb when 'my_reputation_accesses' then answer='[[]]'::jsonb when 'my_dinerpass_artwork' then answer='[null]'::jsonb when 'my_review_reward_progress' then answer='[null]'::jsonb when 'my_privacy_choices' then answer='[{"recorded_at":null,"notice_version":null,"sharing_requested":false,"signup_acknowledged":false}]'::jsonb else false end) then raise exception 'UNEXPECTED_NO_IDENTITY_RESULT: %',f.proname;end if;
   empty_count:=empty_count+1;
  else
   if msg not in ('LOGIN_RICHIESTO','RISTORANTE_NON_AUTORIZZATO','OPERATORE_NON_AUTORIZZATO','SUPPORT_LOGIN_REQUIRED','ACCESSO_CLIENTE_RICHIESTO','CONDIVISIONE_NON_ATTIVA','RISTORANTE_NON_VERIFICATO','STUDIO_ACCESS_DENIED','RECENSIONE_NON_VALIDA','BOOKING_PROFILE_FORBIDDEN','ACCESSO_NON_AUTORIZZATO','RICHIESTA_NON_VALIDA') then raise exception 'UNEXPECTED_NO_IDENTITY_ERROR: % %',f.proname,msg;end if;
   denied:=denied+1;
  end if;
 end loop;
 if n<>45 or denied<>40 or empty_count<>5 then raise exception 'RPC_COVERAGE_CHANGED: % % %',n,denied,empty_count;end if;
 perform set_config('qa.rpc_probe_results',jsonb_build_object('total',n,'rejected',denied,'safe_empty',empty_count)::text,true);
end $test$;
select current_setting('qa.rpc_probe_results')::jsonb as outcomes;
rollback;
