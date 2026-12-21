-- Hosted synthetic QA only; no persistent schema or data changes.
begin;
set local lock_timeout='3s';
do $$ begin
 if not exists(select 1 from pg_trigger where tgname='gd_qa_block_external_signup' and tgenabled='O') or exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid') or (select count(*) from auth.users)<>5 or exists(select 1 from auth.sessions) or exists(select 1 from public.reviews) or exists(select 1 from public.vouchers) then raise exception 'QA_ONLY_EMPTY_FIXTURE'; end if;
 if to_regprocedure('public.publish_guest_review_criteria(uuid,integer,integer,integer,text)') is not null then raise exception 'QA_CONCURRENT_CANDIDATE_PRESENT'; end if;
end $$;
ALTER TABLE public.reviews ADD COLUMN courtesy_score integer, ADD COLUMN punctuality_score integer, ADD COLUMN behavior_score integer;
ALTER TABLE public.reviews ADD CONSTRAINT reviews_criteria_consistent CHECK (
 (courtesy_score IS NULL AND punctuality_score IS NULL AND behavior_score IS NULL)
 OR (courtesy_score IS NOT NULL AND punctuality_score IS NOT NULL AND behavior_score IS NOT NULL
 AND courtesy_score BETWEEN 1 AND 10 AND punctuality_score BETWEEN 1 AND 10 AND behavior_score BETWEEN 1 AND 10
 AND rating = (courtesy_score + punctuality_score + behavior_score + 1)/3));
CREATE FUNCTION public.publish_guest_review_criteria(p_visit_id uuid,p_courtesy integer,p_punctuality integer,p_behavior integer,p_comment text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE new_review uuid;
BEGIN
 IF auth.uid() IS NULL OR p_courtesy IS NULL OR p_punctuality IS NULL OR p_behavior IS NULL
 OR p_courtesy NOT BETWEEN 1 AND 10 OR p_punctuality NOT BETWEEN 1 AND 10 OR p_behavior NOT BETWEEN 1 AND 10 THEN
  RAISE EXCEPTION 'RECENSIONE_NON_VALIDA';
 END IF;
 new_review := public.publish_guest_review(p_visit_id,(p_courtesy+p_punctuality+p_behavior+1)/3,p_comment);
 UPDATE public.reviews SET courtesy_score=p_courtesy,punctuality_score=p_punctuality,behavior_score=p_behavior WHERE id=new_review AND rater_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'RECENSIONE_NON_VALIDA'; END IF;
 RETURN new_review;
END;
$function$;
REVOKE ALL ON FUNCTION public.publish_guest_review_criteria(uuid,integer,integer,integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_guest_review_criteria(uuid,integer,integer,integer,text) TO authenticated;

do $qa$
declare ca uuid; cb uuid; ma uuid; mb uuid; ra uuid; tok uuid; vis uuid; lastreview uuid; vouch uuid; vcode text; ts timestamptz; rr jsonb; i int;
begin
 select id into strict ca from auth.users where email='customer-b@gooddiner-qa.invalid';
 select id into strict cb from auth.users where email='customer-a@gooddiner-qa.invalid';
 select id into strict ma from auth.users where email='merchant-a@gooddiner-qa.invalid';
 select id into strict mb from auth.users where email='merchant-b@gooddiner-qa.invalid';
 select id into strict ra from public.restaurants where owner_id=ma;
 if has_function_privilege('anon','public.publish_guest_review_criteria(uuid,integer,integer,integer,text)','EXECUTE') then raise exception 'FAIL_ANON_GRANT';end if;
 insert into gd_private.review_eligibility(customer_id,adult_verified_at,adult_method,review_consent_at,review_notice_version) values(ca,now()-interval '30 days','operator_in_person',now()-interval '30 days','review-consent-v1') on conflict(customer_id) do update set adult_verified_at=excluded.adult_verified_at,adult_method=excluded.adult_method,review_consent_at=excluded.review_consent_at,review_notice_version=excluded.review_notice_version;
 for i in 1..10 loop
  ts:=now()-make_interval(days=>11-i);
  insert into gd_private.visit_tokens(customer_id,created_at,expires_at,consumed_at,consumed_by) values(ca,ts-interval '30 seconds',ts+interval '60 seconds',ts,ra) returning id into tok;
  insert into public.visits(token_id,customer_id,restaurant_id,scanned_by,guest_nickname,guest_code,visited_on,checked_in_at) select tok,ca,ra,ma,nickname,customer_code,(ts at time zone 'Europe/Rome')::date,ts from public.profiles where id=ca returning id into vis;
  if i=1 then
   perform set_config('request.jwt.claim.sub',mb::text,true);
   perform set_config('request.jwt.claims',jsonb_build_object('sub',mb,'role','authenticated','aal','aal1')::text,true);
   execute 'set local role authenticated';
   begin perform public.publish_guest_review_criteria(vis,9,8,10,'Recensione sintetica QA');raise exception 'FAIL_FOREIGN_MERCHANT';exception when raise_exception then if sqlerrm<>'RISTORANTE_NON_AUTORIZZATO' then raise;end if;end;
   execute 'reset role';
  end if;
  perform set_config('request.jwt.claim.sub',ma::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',ma,'role','authenticated','aal','aal1')::text,true);
  execute 'set local role authenticated';
  if i=1 then
   begin perform public.publish_guest_review_criteria(vis,9,null,10,'Recensione sintetica QA');raise exception 'FAIL_MISSING_SCORE';exception when raise_exception then if sqlerrm<>'RECENSIONE_NON_VALIDA' then raise;end if;end;
   begin perform public.publish_guest_review_criteria(vis,11,8,10,'Recensione sintetica QA');raise exception 'FAIL_OUT_OF_RANGE';exception when raise_exception then if sqlerrm<>'RECENSIONE_NON_VALIDA' then raise;end if;end;
  end if;
  lastreview:=public.publish_guest_review_criteria(vis,9,8,10,'Recensione sintetica QA');
  if i=1 then
   begin perform public.publish_guest_review_criteria(vis,9,8,10,'Recensione sintetica QA duplicata');raise exception 'FAIL_DUPLICATE';exception when raise_exception then if sqlerrm<>'VISITA_GIA_RECENSITA' then raise;end if;end;
  end if;
  execute 'reset role';
  if not exists(select 1 from public.reviews where id=lastreview and rating=9 and courtesy_score=9 and punctuality_score=8 and behavior_score=10 and status='pending') then raise exception 'FAIL_SCORE_PERSISTENCE';end if;
  update public.reviews set created_at=case when i=10 then now()-interval '23 hours' else now()-interval '25 hours' end where id=lastreview;
 end loop;
 perform gd_private.process_review_lifecycle(200);
 if gd_private.reward_positive_count(ca)<>9 or exists(select 1 from public.vouchers where customer_id=ca) then raise exception 'FAIL_NINE_NO_VOUCHER';end if;
 if not exists(select 1 from public.reviews where id=lastreview and status='pending') then raise exception 'FAIL_DELAY_24H';end if;
 update public.reviews set created_at=now()-interval '25 hours' where id=lastreview;
 perform gd_private.process_review_lifecycle(200);
 if gd_private.reward_positive_count(ca)<>10 or (select count(*) from public.vouchers where customer_id=ca and milestone=10 and status='pending')<>1 then raise exception 'FAIL_TEN_VOUCHER';end if;
 select id into strict vouch from public.vouchers where customer_id=ca and milestone=10;
 perform gd_private.process_review_lifecycle(200);
 if (select count(*) from public.vouchers where customer_id=ca)<>1 then raise exception 'FAIL_IDEMPOTENCE';end if;
 perform set_config('request.jwt.claim.sub',ma::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ma,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 perform public.gooddiner_rewards('offer_set',jsonb_build_object('restaurant_id',ra,'enabled',true,'percent',20));
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',cb::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',cb,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 if exists(select 1 from public.vouchers where id=vouch) then raise exception 'FAIL_VOUCHER_RLS';end if;
 begin perform public.gooddiner_rewards('claim',jsonb_build_object('restaurant_id',ra,'voucher_id',vouch,'percent',20));raise exception 'FAIL_FOREIGN_CLAIM';exception when raise_exception then if sqlerrm<>'PREMIO_NON_DISPONIBILE' then raise;end if;end;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',ca::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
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
 begin perform public.gooddiner_rewards('redeem',jsonb_build_object('restaurant_id',ra,'visit_id',vis,'code',vcode));raise exception 'FAIL_DOUBLE_REDEMPTION';exception when raise_exception then if sqlerrm not in ('BUONO_NON_VALIDO','BUONO_GIA_USATO_PER_VISITA') then raise;end if;end;
 execute 'reset role';
 if not exists(select 1 from public.vouchers where id=vouch and status='redeemed' and redeemed_visit_id=vis) then raise exception 'FAIL_REDEEMED_STATE';end if;
end $qa$;
rollback;
select 'PASS' as anon_denied,'PASS' as foreign_merchant,'PASS' as missing_score,'PASS' as out_of_range,'PASS' as duplicate,'PASS' as three_scores_and_average,'PASS' as delay_24h,'PASS' as nine_no_voucher,'PASS' as ten_one_voucher,'PASS' as idempotence,'PASS' as voucher_rls,'PASS' as foreign_claim,'PASS' as claim_20_percent,'PASS' as redeem_20_percent,'PASS' as double_redeem,'PASS' as redeemed_state,(select count(*) from public.reviews) as reviews_after,(select count(*) from public.vouchers) as vouchers_after,to_regprocedure('public.publish_guest_review_criteria(uuid,integer,integer,integer,text)') is null as candidate_rolled_back;
