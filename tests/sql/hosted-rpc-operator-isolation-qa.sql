-- Hosted QA only. Confirm a real fixture customer's authenticated role cannot use Studio RPCs.
begin;
do $guard$
declare u uuid;
begin
 if to_regclass('gd_qa.browser_test_lease') is null then raise exception 'QA_ONLY';end if;
 if exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) then raise exception 'QA_BROWSER_BUSY';end if;
 select p.id into u from public.profiles p join auth.users a on a.id=p.id where p.role='customer' and a.email_confirmed_at is not null and a.deleted_at is null and (a.banned_until is null or a.banned_until<=now()) and not a.is_anonymous and not exists(select 1 from gd_studio_private.operators where user_id=p.id) and not exists(select 1 from public.restaurants where owner_id=p.id) limit 1;
 if u is null then raise exception 'QA_CUSTOMER_FIXTURE_MISSING';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated','aal','aal1')::text,true);
end $guard$;
set local role authenticated;
do $test$
declare probe text; err text; n int:=0;
begin
 foreach probe in array array[
  'public.gooddiner_ai_moderation_quota()',
  'public.gooddiner_email_campaigns(''preview'',''{}''::jsonb)',
  'public.gooddiner_no_show_feedback(''operator_list'',''{}''::jsonb)',
  'public.gooddiner_operator_restaurants(''list'',''{}''::jsonb)',
  'public.gooddiner_privacy_operator_queue()',
  'public.gooddiner_reputation_pilot(''list'',''{}''::jsonb)',
  'public.gooddiner_retention_hold(''visit'',''synthetic'', ''QA synthetic reason'',now()+interval ''1 day'')',
  'public.gooddiner_review_moderation(''list'',''{}''::jsonb)',
  'public.gooddiner_stop_reputation(''QA synthetic reason'')',
  'public.gooddiner_support(''operator_list'',''{}''::jsonb)',
  'public.marketing_rewards_operator(''list'',''{}''::jsonb)',
  'public.record_review_adult_check(auth.uid(),true,''operator_remote'')'
 ] loop
  err:=null;
  begin execute 'select '||probe;raise exception 'QA_PROBE_UNEXPECTED_SUCCESS';exception when others then err:=sqlerrm;end;
  if err not in ('OPERATORE_NON_AUTORIZZATO','SUPPORT_OPERATOR_FORBIDDEN','STUDIO_ACCESS_DENIED') then raise exception 'QA_OPERATOR_GATE_FAILED: % %',probe,err;end if;
  n:=n+1;
 end loop;
 if n<>12 then raise exception 'QA_OPERATOR_COVERAGE';end if;
 perform set_config('qa.rpc_operator_probe',n::text,true);
end $test$;
select current_setting('qa.rpc_operator_probe')::int as customer_denied_operator_calls;
rollback;
