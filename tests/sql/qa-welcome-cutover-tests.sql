
select public.qa_welcome_assert((select count(*)=1 from pg_trigger where tgrelid='public.reviews'::regclass and not tgisinternal and tgfoid in ('gd_private.award_dinerpass_on_review()'::regprocedure,'gd_private.welcome_on_review_qa()'::regprocedure)),'single issuance trigger after switch');
select public.qa_welcome_assert(not has_table_privilege('authenticated','gd_private.welcome_cutover_routes','insert'),'no direct cohort writes');
select public.qa_welcome_assert(not has_function_privilege('authenticated','gd_private.welcome_cutover_route(uuid)','execute'),'no external cohort reassignment');
select public.qa_welcome_assert(not (select enabled from gd_private.welcome_program),'cutover does not activate promotion');
select public.qa_welcome_assert(gd_private.welcome_cutover_route('10000000-0000-4000-8000-000000000007')='legacy','existing account permanently historical');
select public.qa_welcome_visit(7,1,now()-interval '1 day');
select public.qa_welcome_assert((select count(*)=1 from public.vouchers where milestone=10 and status='available'),'old claimed voucher retained exactly');
select public.qa_welcome_assert((select count(*)=1 from public.vouchers where milestone=20 and status='pending'),'historical carry continues to twentieth milestone');
select public.qa_welcome_assert((select expired_positive=18 from gd_private.review_reward_carry where customer_id='10000000-0000-4000-8000-000000000007'),'carry unchanged');
select public.qa_welcome_assert((select n=2 from gd_private.qa_cosmetic_calls where customer_id='10000000-0000-4000-8000-000000000007'),'legacy cosmetics called before and after cutover');
update gd_private.welcome_program set enabled=true;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claim.session_id','20000000-0000-4000-8000-000000000001',true);
select public.gooddiner_welcome_offer_qa('30000000-0000-4000-8000-000000000001',true,true);
do $$declare receipt jsonb;begin receipt:=public.gooddiner_welcome_campaign_qa('30000000-0000-4000-8000-000000000001',false);perform set_config('qa.cutover_token',receipt->>'token',true);end$$;
update gd_private.welcome_qr_campaigns set issued_at=now()-interval '31 days';
insert into auth.users(id,created_at,email_confirmed_at,raw_user_meta_data)
select ('10000000-0000-4000-8000-00000000000'||n)::uuid,clock_timestamp()-interval '30 days',clock_timestamp()-interval '29 days',
case when n=4 then jsonb_build_object('gd_marketing_restaurant','30000000-0000-4000-8000-000000000001','gd_marketing_channel','flyer','gd_welcome_campaign',current_setting('qa.cutover_token')) else '{}'::jsonb end
from generate_series(4,6)n;
insert into public.profiles select id,'customer' from auth.users where right(id::text,1) in ('4','5','6');
insert into gd_private.review_eligibility select id,now()-interval '29 days',now()-interval '29 days' from auth.users where right(id::text,1) in ('4','6');
select public.qa_welcome_assert(gd_private.welcome_cutover_route('10000000-0000-4000-8000-000000000004')='new','verified QR new cohort');
select public.qa_welcome_assert(gd_private.welcome_cutover_route('10000000-0000-4000-8000-000000000006')='new','direct signup new cohort without bonus');
select public.qa_welcome_visit(4,1,now()-interval '10 days'+n*interval '1 hour') from generate_series(1,5)n;
select public.qa_welcome_assert((select count(*)=1 and min(threshold)=5 and min(kind)='discount20' from gd_private.welcome_awards where customer_id='10000000-0000-4000-8000-000000000004'),'new QR fifth visit gives one welcome award');
select public.qa_welcome_assert((select n=5 from gd_private.qa_cosmetic_calls where customer_id='10000000-0000-4000-8000-000000000004'),'new cohort still calls DinerPass cosmetic unlocks');
select public.qa_welcome_visit(6,1,now()-interval '9 days'+n*interval '1 hour') from generate_series(1,10)n;
select public.qa_welcome_assert((select count(*)=1 and min(threshold)=10 from gd_private.welcome_awards where customer_id='10000000-0000-4000-8000-000000000006'),'new ordinary tenth visit gives one award');
-- Ineligible new account must not fall through to legacy even after 10 published fixture reviews.
select public.qa_welcome_visit(5,1,now()-interval '8 days'+n*interval '1 hour') from generate_series(1,10)n;
select public.qa_welcome_assert((select route='new' from gd_private.welcome_cutover_routes where customer_id='10000000-0000-4000-8000-000000000005'),'ineligible new account routed new');
select public.qa_welcome_assert(not exists(select 1 from gd_private.welcome_awards where customer_id='10000000-0000-4000-8000-000000000005'),'ineligible customer receives no new reward');
select public.qa_welcome_assert(not exists(select 1 from public.vouchers where customer_id in ('10000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000006')),'new cohort cannot receive legacy vouchers');
-- Pause only in fixture to prove no fallback. No change to Alex's live flag.
update gd_private.welcome_program set enabled=false;
select public.qa_welcome_visit(5,1,now()-interval '7 days'+n*interval '1 hour') from generate_series(1,10)n;
select public.qa_welcome_assert(not exists(select 1 from public.vouchers where customer_id='10000000-0000-4000-8000-000000000005'),'paused new cohort does not fallback to legacy');
select public.qa_welcome_assert((select count(*)=2 from public.vouchers),'exact legacy voucher count unchanged by new reviews');
select public.qa_welcome_assert(not gd_private.welcome_enroll('10000000-0000-4000-8000-000000000007'),'historical account not enrolled in new program');
rollback;
