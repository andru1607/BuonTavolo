-- Run ONLY against GoodDiner QA, never production. SQL claims are simulated.
-- All fixtures are transaction-local; no device registration, secret creation or send.
begin;
do $test$
declare u uuid; err text; ready boolean; scenario int; expected boolean;
begin
 if to_regnamespace('gd_qa') is null then raise exception 'QA_ONLY';end if;
 if exists(select 1 from gd_private.push_devices) or exists(select 1 from gd_private.push_settings where public_key is not null or secret_id is not null or worker_last_at is not null) then raise exception 'QA_STATE_CHANGED';end if;
 select p.id into u from public.profiles p join auth.users a on a.id=p.id where a.email_confirmed_at is not null and not a.is_anonymous limit 1;
 if u is null then raise exception 'QA_FIXTURE_MISSING';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 for scenario in 1..6 loop
  expected:=scenario=6;
  update gd_private.push_settings set
   public_key=case when scenario=1 then null else 'B'||repeat('A',86) end,
   secret_id=case when scenario=4 then null else '00000000-0000-4000-8000-000000000001'::uuid end,
   worker_last_at=case when scenario=2 then null when scenario=3 then now()-interval '16 minutes' when scenario=5 then now()-interval '15 minutes' else now() end
  where singleton;
  err:=null;
  begin perform public.gooddiner_push_device('subscribe','{}');exception when others then err:=sqlerrm;end;
  if err is distinct from (case when expected then 'SOTTOSCRIZIONE_NON_VALIDA' else 'PUSH_NON_PRONTE' end) then raise exception 'FAIL_SUBSCRIBE_%: %',scenario,err;end if;
  select (public.gooddiner_push_device('status','{}')->>'ready')::boolean into ready;
  if ready is distinct from expected then raise exception 'FAIL_STATUS_%',scenario;end if;
 end loop;
end $test$;
rollback;
select 'QA_PUSH_READINESS_PASS_12' as outcome,
 (select count(*) from gd_private.push_settings where public_key is not null or secret_id is not null or worker_last_at is not null) as config_rows_changed,
 (select count(*) from gd_private.push_devices) as devices,
 has_function_privilege('anon','public.gooddiner_push_device(text,jsonb)','execute') as anon_execute,
 has_function_privilege('authenticated','public.gooddiner_push_device(text,jsonb)','execute') as authenticated_execute;
