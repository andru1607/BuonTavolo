-- Exact activation rehearsal for the already installed hosted QA engine.
-- Existing account stays legacy. New account gets the ordinary threshold.
-- Client grants are temporary inside the transaction; no permanent activation.
begin;
do $guard$
begin
 if to_regclass('gd_qa.browser_test_lease') is null then raise exception 'QA_ONLY';end if;
 if exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) or exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid') then raise exception 'QA_NOT_ISOLATED';end if;
 if not exists(select 1 from gd_private.welcome_program p cross join gd_private.welcome_cutover c where p.singleton and c.singleton and not p.enabled and p.allocated_slots=0 and p.starts_at='infinity' and c.starts_at='infinity') or exists(select 1 from gd_private.welcome_accounts) or exists(select 1 from gd_private.welcome_awards) or exists(select 1 from gd_private.welcome_cutover_routes) or exists(select 1 from gd_private.welcome_qr_signup_proof) then raise exception 'QA_NOT_DORMANT';end if;
end $guard$;
lock table auth.users in share row exclusive mode;
lock table public.reviews in share row exclusive mode;
grant execute on function public.gooddiner_welcome_campaign_qa(uuid,boolean),public.gooddiner_welcome_marketing_qa(uuid),public.gooddiner_welcome_reprint_qa(uuid,text),public.gooddiner_welcome_offer_qa(uuid,boolean,boolean),public.gooddiner_welcome_progress_qa(),public.gooddiner_welcome_claim_qa(uuid,uuid),public.gooddiner_welcome_redeem_qa(uuid,uuid,text) to authenticated;
do $test$
declare cutoff timestamptz:=clock_timestamp(); old_user uuid; new_user uuid:=gen_random_uuid(); old_session uuid:=gen_random_uuid(); new_session uuid:=gen_random_uuid(); result jsonb;
begin
 perform set_config('gooddiner.test_fixture','enabled',true);
 select p.id into old_user from public.profiles p join auth.users u on u.id=p.id where p.role='customer' and u.created_at<cutoff and gd_private.welcome_customer_ok(u.id) limit 1;
 if old_user is null then raise exception 'QA_OLD_ELIGIBLE_CUSTOMER_MISSING';end if;
 update gd_private.welcome_program set enabled=true,starts_at=cutoff where singleton;
 update gd_private.welcome_cutover set starts_at=cutoff where singleton;
 if not gd_private.welcome_active() then raise exception 'QA_ACTIVATION_FAILED';end if;
 insert into auth.users(id,email,created_at,updated_at,email_confirmed_at,raw_user_meta_data)
 values(new_user,new_user::text||'@gooddiner-qa.invalid',cutoff+interval '1 millisecond',clock_timestamp(),clock_timestamp(),jsonb_build_object('nickname','QA activation ordinary'));
 insert into gd_private.review_eligibility(customer_id,adult_verified_at,adult_method,review_consent_at,review_notice_version) values(new_user,now(),'operator_remote',now(),'review-consent-v1') on conflict(customer_id) do update set adult_verified_at=excluded.adult_verified_at,adult_method=excluded.adult_method,review_consent_at=excluded.review_consent_at,review_notice_version=excluded.review_notice_version;
 insert into auth.sessions(id,user_id,created_at,updated_at,not_after) values(old_session,old_user,now(),now(),now()+interval '1 hour'),(new_session,new_user,now(),now(),now()+interval '1 hour');
 perform set_config('request.jwt.claim.sub',old_user::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',old_user,'role','authenticated','session_id',old_session)::text,true);
 execute 'set local role authenticated';
 result:=public.gooddiner_welcome_progress_qa();
 execute 'reset role';
 if result->'available' is distinct from 'false'::jsonb or result->'legacy' is distinct from 'true'::jsonb then raise exception 'QA_LEGACY_ROUTE_FAILED';end if;
 perform set_config('request.jwt.claim.sub',new_user::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',new_user,'role','authenticated','session_id',new_session)::text,true);
 execute 'set local role authenticated';
 result:=public.gooddiner_welcome_progress_qa();
 execute 'reset role';
 if result->'available' is distinct from 'true'::jsonb or (result->>'threshold')::int is distinct from 10 or (result->>'positive')::int is distinct from 0 then raise exception 'QA_ORDINARY_ROUTE_FAILED';end if;
 if gd_private.welcome_cutover_route(old_user)<>'legacy' or gd_private.welcome_cutover_route(new_user)<>'new' then raise exception 'QA_ROUTE_MISMATCH';end if;
 if exists(select 1 from gd_private.welcome_qr_signup_proof where user_id=new_user) or (select allocated_slots from gd_private.welcome_program where singleton)<>0 then raise exception 'QA_ORDINARY_CONSUMED_BONUS';end if;
 if (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'gooddiner_welcome_%' and has_function_privilege('authenticated',p.oid,'execute') and not has_function_privilege('anon',p.oid,'execute'))<>7 then raise exception 'QA_CLIENT_GRANTS_FAILED';end if;
end $test$;
rollback;
select 'QA_COORDINATED_ACTIVATION_REHEARSAL_PASS' outcome,
 (select enabled from gd_private.welcome_program where singleton) enabled,
 (select starts_at::text from gd_private.welcome_program where singleton) program_cutoff,
 (select starts_at::text from gd_private.welcome_cutover where singleton) route_cutoff,
 (select count(*) from gd_private.welcome_accounts) accounts,
 (select count(*) from gd_private.welcome_cutover_routes) routes,
 (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'gooddiner_welcome_%' and has_function_privilege('authenticated',p.oid,'execute')) welcome_grants;
