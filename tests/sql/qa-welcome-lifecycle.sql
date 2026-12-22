begin;
select public.qa_welcome_assert(not (select enabled from gd_private.welcome_program),'disabled by default');
select public.qa_welcome_assert(not has_table_privilege('authenticated','gd_private.welcome_awards','select'),'no direct voucher reads');
select public.qa_welcome_assert(not has_table_privilege('authenticated','gd_private.welcome_awards','insert'),'no direct voucher writes');
select public.qa_welcome_assert(not has_function_privilege('anon','public.gooddiner_welcome_progress_qa()','execute'),'anonymous RPC denied');
select public.qa_welcome_assert(not has_function_privilege('authenticated','gd_private.welcome_refresh(uuid)','execute'),'cannot issue arbitrary award');
update gd_private.welcome_program set enabled=true,starts_at=now()-interval '60 days';
-- Switch to authenticated claims like a request, fixture only.
create function public.qa_welcome_login(n int) returns void language plpgsql as $$begin perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-00000000000'||n,true);perform set_config('request.jwt.claim.session_id','20000000-0000-4000-8000-00000000000'||n,true);end$$;
set local role authenticated;
select public.qa_welcome_login(1);
select public.qa_welcome_assert(public.gooddiner_welcome_offer_qa('30000000-0000-4000-8000-000000000001',true,true),'owner opts in');
do $$begin perform public.gooddiner_welcome_offer_qa('30000000-0000-4000-8000-000000000002',true,true);raise exception 'unexpected';exception when raise_exception then if sqlerrm<>'WELCOME_DENIED' then raise;end if;raise notice 'PASS cross-venue opt-in rejected';end$$;
select public.qa_welcome_login(2);
select public.gooddiner_welcome_offer_qa('30000000-0000-4000-8000-000000000002',true,true);

select public.qa_welcome_login(1);
do $$declare receipt jsonb;begin
 receipt:=public.gooddiner_welcome_campaign_qa('30000000-0000-4000-8000-000000000001',false);
 perform set_config('qa.campaign_token',receipt->>'token',true);
 perform public.qa_welcome_assert(length(receipt->>'token')=64,'server-issued random campaign');
end$$;
do $$begin perform public.gooddiner_welcome_campaign_qa('30000000-0000-4000-8000-000000000001',false);raise exception 'unexpected';exception when raise_exception then if sqlerrm<>'WELCOME_CAMPAIGN_EXISTS' then raise;end if;raise notice 'PASS no accidental campaign rotation';end$$;
do $$begin perform public.gooddiner_welcome_campaign_qa('30000000-0000-4000-8000-000000000002',true);raise exception 'unexpected';exception when raise_exception then if sqlerrm<>'WELCOME_DENIED' then raise;end if;raise notice 'PASS other venue campaign denied';end$$;
reset role;
-- Backdated fixture history is synthetic; campaign precedes simulated signup.
update gd_private.welcome_qr_campaigns set issued_at=now()-interval '31 days';
insert into auth.users(id,created_at,email_confirmed_at,raw_user_meta_data)
select ('10000000-0000-4000-8000-00000000000'||n)::uuid,clock_timestamp()-interval '30 days',case when n<>8 then clock_timestamp()-interval '29 days' end,
case when n in (4,5,8,9) then jsonb_build_object('gd_marketing_restaurant','30000000-0000-4000-8000-000000000001','gd_marketing_channel','flyer','gd_welcome_campaign',case when n=9 then repeat('f',64) else current_setting('qa.campaign_token') end) else '{}'::jsonb end
from generate_series(4,9)n where n<>7;
insert into auth.sessions select ('20000000-0000-4000-8000-00000000000'||n)::uuid,('10000000-0000-4000-8000-00000000000'||n)::uuid,null from generate_series(4,9)n where n<>7;
insert into public.profiles select id,'customer' from auth.users where right(id::text,1) in ('4','5','6','8','9');
insert into gd_private.review_eligibility select id,now()-interval '29 days',now()-interval '29 days' from auth.users where right(id::text,1) in ('4','5','6','8','9');
insert into gd_private.marketing_signup_sources select id,'30000000-0000-4000-8000-000000000001','flyer',case when right(id::text,1)='9' then now() else created_at end from auth.users where right(id::text,1) in ('4','5','8','9');
insert into gd_private.marketing_referrals select user_id,restaurant_id,channel,created_at from gd_private.marketing_signup_sources where right(user_id::text,1) in ('4','5','8','9');
select public.qa_welcome_assert((select count(*)=3 from gd_private.welcome_qr_signup_proof),'verified campaign captured at signup only');
select public.qa_welcome_assert(not exists(select 1 from auth.users where raw_user_meta_data ? 'gd_welcome_campaign'),'campaign token stripped from Auth metadata');
select public.qa_welcome_assert(not has_table_privilege('authenticated','gd_private.welcome_qr_signup_proof','insert'),'cannot forge campaign proof');
update auth.users set raw_user_meta_data=jsonb_build_object('gd_marketing_restaurant','30000000-0000-4000-8000-000000000001','gd_marketing_channel','flyer','gd_welcome_campaign',current_setting('qa.campaign_token')) where id='10000000-0000-4000-8000-000000000009';
select public.qa_welcome_assert(not exists(select 1 from gd_private.welcome_qr_signup_proof where user_id='10000000-0000-4000-8000-000000000009'),'later user metadata update cannot grant bonus');
-- Rotate explicitly: already-captured proofs remain, revoked QR cannot grant new bonus.
set local role authenticated;
select public.qa_welcome_login(1);
do $$begin perform public.gooddiner_welcome_campaign_qa('30000000-0000-4000-8000-000000000001',true);end$$;
reset role;
insert into auth.users(id,created_at,email_confirmed_at,raw_user_meta_data) values('10000000-0000-4000-8000-000000000010',clock_timestamp(),clock_timestamp(),jsonb_build_object('gd_marketing_restaurant','30000000-0000-4000-8000-000000000001','gd_marketing_channel','flyer','gd_welcome_campaign',current_setting('qa.campaign_token')));
select public.qa_welcome_assert(not exists(select 1 from gd_private.welcome_qr_signup_proof where user_id='10000000-0000-4000-8000-000000000010'),'revoked flyer token rejected for new signup');
select public.qa_welcome_assert((select count(*)=3 from gd_private.welcome_qr_signup_proof),'rotation preserves previous signup proofs');
set local role authenticated;

select public.qa_welcome_login(4);
select public.qa_welcome_assert((public.gooddiner_welcome_progress_qa()->>'threshold')::int=5,'QR threshold five');
select public.qa_welcome_login(6);
select public.qa_welcome_assert((public.gooddiner_welcome_progress_qa()->>'threshold')::int=10,'ordinary threshold ten');
select public.qa_welcome_login(9);
select public.qa_welcome_assert((public.gooddiner_welcome_progress_qa()->>'threshold')::int=10,'forged flyer attribution and metadata update rejected');
select public.qa_welcome_login(7);
select public.qa_welcome_assert(public.gooddiner_welcome_progress_qa()->>'available'='false','legacy wallet excluded from cutover');
select public.qa_welcome_login(8);
do $$begin perform public.gooddiner_welcome_progress_qa();raise exception 'unexpected';exception when raise_exception then if sqlerrm<>'WELCOME_DENIED' then raise;end if;raise notice 'PASS unverified denied';end$$;
select public.qa_welcome_login(4);
select set_config('request.jwt.claim.session_id','20000000-0000-4000-8000-000000000005',true);
do $$begin perform public.gooddiner_welcome_progress_qa();raise exception 'unexpected';exception when raise_exception then if sqlerrm<>'WELCOME_DENIED' then raise;end if;raise notice 'PASS mismatched session denied';end$$;
reset role;
-- Five valid reviews, plus negative/pending/voided: must not qualify early.
select public.qa_welcome_visit(4,1,now()-interval '8 days',7);
select public.qa_welcome_visit(4,1,now()-interval '7 days',9,'pending');
select public.qa_welcome_visit(4,1,now()-interval '6 days',9,'published','voided');
select public.qa_welcome_visit(4,1,now()-interval '5 days'+n*interval '1 hour') from generate_series(1,4)n;
select public.qa_welcome_assert((select count(*)=0 from gd_private.welcome_awards where customer_id='10000000-0000-4000-8000-000000000004'),'four positives no award');
select public.qa_welcome_visit(4,1,now()-interval '4 days');
select public.qa_welcome_assert((select count(*)=1 and min(kind)='discount20' and min(threshold)=5 from gd_private.welcome_awards where customer_id='10000000-0000-4000-8000-000000000004'),'fifth same venue automatic 20 percent');
select public.qa_welcome_assert((select count(*)=5 from gd_private.welcome_award_visits p join gd_private.welcome_awards a on a.id=p.award_id where a.customer_id='10000000-0000-4000-8000-000000000004'),'exactly five proof visits');
select public.qa_welcome_assert((select count(*)=1 from gd_private.welcome_award_venues q join gd_private.welcome_awards a on a.id=q.award_id where a.customer_id='10000000-0000-4000-8000-000000000004' and q.restaurant_id='30000000-0000-4000-8000-000000000001'),'discount locked to earned venue');
select public.qa_welcome_assert((select bool_and(expires_at=matured_at+interval '60 days') from gd_private.welcome_awards),'60 day validity');
select public.qa_welcome_visit(5,1,now()-interval '6 days'+n*interval '1 hour') from generate_series(1,2)n;
select public.qa_welcome_visit(5,2,now()-interval '5 days'+n*interval '1 hour') from generate_series(1,3)n;
select public.qa_welcome_assert((select count(*)=1 and min(kind)='coffee' and min(threshold)=5 from gd_private.welcome_awards where customer_id='10000000-0000-4000-8000-000000000005'),'five visits across two venues coffee');
select public.qa_welcome_assert((select count(*)=2 from gd_private.welcome_award_venues q join gd_private.welcome_awards a on a.id=q.award_id where a.customer_id='10000000-0000-4000-8000-000000000005'),'only visited opted-in coffee venues');
select public.qa_welcome_visit(6,1,now()-interval '5 days'+n*interval '1 hour') from generate_series(1,9)n;
select public.qa_welcome_assert((select count(*)=0 from gd_private.welcome_awards where customer_id='10000000-0000-4000-8000-000000000006'),'ordinary nine no award');
select public.qa_welcome_visit(6,1,now()-interval '3 days');
select public.qa_welcome_assert((select count(*)=1 and min(threshold)=10 from gd_private.welcome_awards where customer_id='10000000-0000-4000-8000-000000000006'),'ordinary tenth award');
select set_config('qa.award4',(select id::text from gd_private.welcome_awards where customer_id='10000000-0000-4000-8000-000000000004'),true);
select set_config('qa.award5',(select id::text from gd_private.welcome_awards where customer_id='10000000-0000-4000-8000-000000000005'),true);
set local role authenticated;
select public.qa_welcome_login(4);
select public.qa_welcome_assert(public.gooddiner_welcome_progress_qa()->>'threshold'='10' and public.gooddiner_welcome_progress_qa()->>'positive'='0','welcome consumed, ordinary reset');
do $$begin perform public.gooddiner_welcome_claim_qa(current_setting('qa.award5')::uuid,'30000000-0000-4000-8000-000000000001');raise exception 'unexpected';exception when raise_exception then if sqlerrm<>'WELCOME_UNAVAILABLE' then raise;end if;raise notice 'PASS other customer award denied';end$$;
do $$begin perform public.gooddiner_welcome_claim_qa(current_setting('qa.award4')::uuid,'30000000-0000-4000-8000-000000000002');raise exception 'unexpected';exception when raise_exception then if sqlerrm<>'WELCOME_UNAVAILABLE' then raise;end if;raise notice 'PASS discount cannot move to another venue';end$$;
select set_config('qa.code4',public.gooddiner_welcome_claim_qa(current_setting('qa.award4')::uuid,'30000000-0000-4000-8000-000000000001')->>'code',true);
select public.qa_welcome_assert(public.gooddiner_welcome_claim_qa(current_setting('qa.award4')::uuid,'30000000-0000-4000-8000-000000000001')->>'code'=current_setting('qa.code4'),'idempotent claim');
select public.qa_welcome_login(5);
do $$begin perform public.gooddiner_welcome_claim_qa(current_setting('qa.award5')::uuid,'30000000-0000-4000-8000-000000000003');raise exception 'unexpected';exception when raise_exception then if sqlerrm<>'WELCOME_UNAVAILABLE' then raise;end if;raise notice 'PASS unvisited coffee venue denied';end$$;
select set_config('qa.code5',public.gooddiner_welcome_claim_qa(current_setting('qa.award5')::uuid,'30000000-0000-4000-8000-000000000002')->>'code',true);
reset role;
-- Subsequent confirmed visit without a review. Same-day Rome constraint.
insert into public.visits values('40000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000004','30000000-0000-4000-8000-000000000001',clock_timestamp(),(now() at time zone 'Europe/Rome')::date,'confirmed');
insert into public.visits values('40000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000005','30000000-0000-4000-8000-000000000002',clock_timestamp(),(now() at time zone 'Europe/Rome')::date,'confirmed');
insert into public.disputes select gen_random_uuid(),r.id,r.customer_id,'pending' from public.reviews r join gd_private.welcome_award_visits p on p.visit_id=r.visit_id where p.award_id=current_setting('qa.award5')::uuid limit 1;
set local role authenticated;
select public.qa_welcome_login(2);
do $$begin perform public.gooddiner_welcome_redeem_qa('30000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000005',current_setting('qa.code5'));raise exception 'unexpected';exception when raise_exception then if sqlerrm<>'WELCOME_UNAVAILABLE' then raise;end if;raise notice 'PASS contested proof holds redemption';end$$;
do $$begin perform public.gooddiner_welcome_redeem_qa('30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000004',current_setting('qa.code4'));raise exception 'unexpected';exception when raise_exception then if sqlerrm<>'WELCOME_DENIED' then raise;end if;raise notice 'PASS other merchant denied';end$$;
select public.qa_welcome_login(1);
select public.gooddiner_welcome_offer_qa('30000000-0000-4000-8000-000000000001',false,false);
select public.qa_welcome_assert(public.gooddiner_welcome_redeem_qa('30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000004',current_setting('qa.code4'))->>'discount_percent'='20','prior commitment honored after opt out');
do $$begin perform public.gooddiner_welcome_redeem_qa('30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000004',current_setting('qa.code4'));raise exception 'unexpected';exception when raise_exception then if sqlerrm<>'WELCOME_UNAVAILABLE' then raise;end if;raise notice 'PASS redemption replay denied';end$$;
reset role;
update public.disputes set status='rejected';
set local role authenticated;
select public.qa_welcome_login(2);
select public.qa_welcome_assert(public.gooddiner_welcome_redeem_qa('30000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000005',current_setting('qa.code5'))->>'kind'='coffee','coffee redeemed after rejected dispute');
reset role;
select public.qa_welcome_assert((select count(*)=1 and min(status)='available' from public.vouchers),'legacy voucher unchanged');
select public.qa_welcome_assert((select count(*)=2 from gd_private.welcome_awards where redeemed_at is not null),'two distinct redemptions');
rollback;
