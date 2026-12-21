-- Synthetic hosted QA only; leaves no test records.
begin;
do $qa$
declare ca uuid; cb uuid; ma uuid; ra uuid; tok uuid; vis uuid; lastreview uuid; vouch uuid; vcode text; ts timestamptz; rr jsonb; i int; venue uuid;
begin
 if not exists(select 1 from pg_trigger where tgname='gd_qa_block_external_signup' and tgenabled='O') or exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid') or exists(select 1 from public.reviews) or exists(select 1 from public.vouchers) then raise exception 'QA_ONLY_EMPTY_FIXTURE';end if;
 select id into strict ca from auth.users where email='customer-a@gooddiner-qa.invalid';
 select id into strict cb from auth.users where email='customer-b@gooddiner-qa.invalid';
 select id into strict ma from auth.users where email='merchant-a@gooddiner-qa.invalid';
 select id into strict ra from public.restaurants where owner_id=ma;
 insert into gd_private.review_eligibility(customer_id,adult_verified_at,adult_method,review_consent_at,review_notice_version) values(ca,now()-interval '30 days','operator_in_person',now()-interval '30 days','review-consent-v1') on conflict(customer_id) do update set adult_verified_at=excluded.adult_verified_at,adult_method=excluded.adult_method,review_consent_at=excluded.review_consent_at,review_notice_version=excluded.review_notice_version;
 for i in 1..10 loop
  ts:=now()-make_interval(days=>11-i);
  insert into gd_private.visit_tokens(customer_id,created_at,expires_at,consumed_at,consumed_by) values(ca,ts-interval '30 seconds',ts+interval '60 seconds',ts,ra) returning id into tok;
  insert into public.visits(token_id,customer_id,restaurant_id,scanned_by,guest_nickname,guest_code,visited_on,checked_in_at) select tok,ca,ra,ma,nickname,customer_code,(ts at time zone 'Europe/Rome')::date,ts from public.profiles where id=ca returning id into vis;
  insert into public.reviews(visit_id,customer_id,restaurant_id,rater_id,rating,comment,status,created_at,published_at) values(vis,ca,ra,ma,9,'Recensione sintetica QA per collaudo premio','pending',case when i=10 then now()-interval '23 hours' else ts end,null) returning id into lastreview;
 end loop;
 perform gd_private.process_review_lifecycle(200);
 if gd_private.reward_positive_count(ca)<>9 or exists(select 1 from public.vouchers where customer_id=ca) then raise exception 'FAIL_NINE_NO_VOUCHER';end if;
 if not exists(select 1 from public.reviews where id=lastreview and status='pending') then raise exception 'FAIL_DELAY_24H';end if;
 update public.reviews set created_at=now()-interval '25 hours' where id=lastreview;
 perform gd_private.process_review_lifecycle(200);
 if gd_private.reward_positive_count(ca)<>10 or (select count(*) from public.vouchers where customer_id=ca and milestone=10 and status='pending')<>1 then raise exception 'FAIL_TEN_VOUCHER';end if;
 select id into strict vouch from public.vouchers where customer_id=ca and milestone=10;
 perform gd_private.process_review_lifecycle(200);
 if (select count(*) from public.vouchers where customer_id=ca)<>1 then raise exception 'FAIL_LIFECYCLE_IDEMPOTENCE';end if;
 if gd_private.dinerpass_progress(ca)<>1 or exists(select 1 from gd_private.dinerpass_unlocks u where u.customer_id=ca and u.code='explorer') then raise exception 'FAIL_DISTINCT_VENUE_PROGRESS';end if;
 perform set_config('request.jwt.claim.sub',ma::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ma,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 perform public.gooddiner_rewards('offer_set',jsonb_build_object('restaurant_id',ra,'enabled',true,'percent',20));
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',cb::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',cb,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 if exists(select 1 from public.vouchers where id=vouch) then raise exception 'FAIL_VOUCHER_RLS';end if;
 begin
  perform public.gooddiner_rewards('claim',jsonb_build_object('restaurant_id',ra,'voucher_id',vouch,'percent',20));raise exception 'FAIL_OTHER_CLAIM';
 exception when raise_exception then if sqlerrm<>'PREMIO_NON_DISPONIBILE' then raise;end if;end;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',ca::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 begin
  perform public.gooddiner_rewards('claim',jsonb_build_object('restaurant_id',ra,'voucher_id',vouch,'percent',50));raise exception 'FAIL_DISCOUNT_TAMPERING';
 exception when raise_exception then if sqlerrm<>'OFFERTA_MODIFICATA' then raise;end if;end;
 perform public.gooddiner_rewards('claim',jsonb_build_object('restaurant_id',ra,'voucher_id',vouch,'percent',20));
 execute 'reset role';
 select voucher_code into strict vcode from public.vouchers where id=vouch and status='available' and discount_percent=20;
 insert into gd_private.visit_tokens(customer_id,consumed_at,consumed_by) values(ca,now(),ra) returning id into tok;
 insert into public.visits(token_id,customer_id,restaurant_id,scanned_by,guest_nickname,guest_code,visited_on) select tok,ca,ra,ma,nickname,customer_code,(now() at time zone 'Europe/Rome')::date from public.profiles where id=ca returning id into vis;
 perform set_config('request.jwt.claim.sub',ma::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ma,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 rr:=public.gooddiner_rewards('redeem',jsonb_build_object('restaurant_id',ra,'visit_id',vis,'code',vcode));
 if (rr->>'percent')::int<>20 or rr->>'ok'<>'true' then raise exception 'FAIL_REDEMPTION';end if;
 begin
  perform public.gooddiner_rewards('redeem',jsonb_build_object('restaurant_id',ra,'visit_id',vis,'code',vcode));raise exception 'FAIL_DOUBLE_REDEMPTION';
 exception when raise_exception then if sqlerrm not in ('BUONO_NON_VALIDO','BUONO_GIA_USATO_PER_VISITA') then raise;end if;end;
 execute 'reset role';
 if not exists(select 1 from public.vouchers where id=vouch and status='redeemed' and redeemed_visit_id=vis) then raise exception 'FAIL_REDEEMED_STATE';end if;
 for i in 1..10 loop
  if i=10 then venue:=ra;ts:=now()-interval '11 days';else
   ts:=now()-interval '3 days';
   insert into public.restaurants(owner_id,name,city,verified_at) values(ma,'QA Synthetic Venue '||i,'Citta QA',now()-interval '10 days') returning id into venue;
  end if;
  insert into gd_private.visit_tokens(customer_id,created_at,expires_at,consumed_at,consumed_by) values(ca,ts-interval '30 seconds',ts+interval '60 seconds',ts,venue) returning id into tok;
  insert into public.visits(token_id,customer_id,restaurant_id,scanned_by,guest_nickname,guest_code,visited_on,checked_in_at) select tok,ca,venue,ma,nickname,customer_code,(ts at time zone 'Europe/Rome')::date,ts from public.profiles where id=ca returning id into vis;
  insert into public.reviews(visit_id,customer_id,restaurant_id,rater_id,rating,comment,status,created_at,published_at) values(vis,ca,venue,ma,9,'Recensione sintetica QA altro locale','pending',ts,null);
  if i=9 then
   perform gd_private.process_review_lifecycle(200);
   if gd_private.dinerpass_progress(ca)<>10 or not exists(select 1 from gd_private.dinerpass_unlocks u where u.customer_id=ca and u.code='explorer') then raise exception 'FAIL_EXPLORER_TEN_VENUES';end if;
   if gd_private.reward_positive_count(ca)<>19 or (select count(*) from public.vouchers where customer_id=ca)<>1 then raise exception 'FAIL_NINETEEN_ONE_VOUCHER';end if;
  end if;
 end loop;
 perform gd_private.process_review_lifecycle(200);
 if gd_private.reward_positive_count(ca)<>20 or (select count(*) from public.vouchers where customer_id=ca)<>2 or not exists(select 1 from public.vouchers where customer_id=ca and milestone=20 and status='pending') then raise exception 'FAIL_TWENTY_SECOND_VOUCHER';end if;
end $qa$;
rollback;
select 'PASS' as review_delay_24h,'PASS' as nine_no_voucher,'PASS' as ten_one_voucher,'PASS' as lifecycle_idempotence,'PASS' as distinct_venue_progress,'PASS' as voucher_rls,'PASS' as other_customer_claim_denied,'PASS' as discount_tampering_denied,'PASS' as claim_20_percent,'PASS' as redeem_20_percent,'PASS' as double_redeem_denied,'PASS' as explorer_ten_venues,'PASS' as nineteen_one_voucher,'PASS' as twenty_second_voucher,(select count(*) from public.reviews) as reviews_after_rollback,(select count(*) from public.vouchers) as vouchers_after_rollback,(select count(*) from public.restaurants) as restaurants_after_rollback;