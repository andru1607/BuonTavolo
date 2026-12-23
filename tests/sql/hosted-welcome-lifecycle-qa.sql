-- Hosted QA only. Synthetic Auth rows, claims and visits; never a physical or HTTP signup.
-- The approved QA fixture guard and all actual Auth/review triggers remain enabled.
begin;
do $test$
declare
 m uuid; v uuid; ms uuid:=gen_random_uuid(); qr uuid:=gen_random_uuid(); full_qr uuid:=gen_random_uuid();
 ordinary uuid:=gen_random_uuid(); historic uuid:=gen_random_uuid(); u uuid; sid uuid;
 code text; token text; r jsonb; tid uuid; vid uuid; aid uuid; nick text; guest text; at_time timestamptz;
 n int; target int; failure text;
begin
 if to_regclass('gd_qa.browser_test_lease') is null then raise exception 'QA_ONLY';end if;
 if exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) then raise exception 'QA_BROWSER_BUSY';end if;
 if not exists(select 1 from gd_private.welcome_program p cross join gd_private.welcome_cutover c where p.singleton and c.singleton and not p.enabled and p.allocated_slots=0 and p.starts_at='infinity' and c.starts_at='infinity') then raise exception 'QA_NOT_DORMANT';end if;
 if exists(select 1 from gd_private.welcome_awards) or exists(select 1 from gd_private.welcome_accounts) or exists(select 1 from gd_private.welcome_qr_signup_proof) or exists(select 1 from gd_private.push_devices) or exists(select 1 from gd_private.booking_email_settings where enabled) then raise exception 'QA_NOT_ISOLATED';end if;
 perform set_config('gooddiner.test_fixture','enabled',true);
 select x.id,x.owner_id into v,m from public.restaurants x where gd_private.welcome_venue_ok(x.id,x.owner_id) limit 1;
 if m is null then raise exception 'QA_MERCHANT_FIXTURE_MISSING';end if;
 insert into auth.sessions(id,user_id,created_at,updated_at,not_after) values(ms,m,now(),now(),now()+interval '1 hour');
 perform set_config('request.jwt.claim.sub',m::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',m,'role','authenticated','session_id',ms)::text,true);
 update gd_private.welcome_program set enabled=true,starts_at=now()-interval '30 days' where singleton;
 update gd_private.welcome_cutover set starts_at=now()-interval '30 days' where singleton;
 if not gd_private.welcome_active() or not public.gooddiner_welcome_offer_qa(v,true,true) then raise exception 'QA_OFFER_FAILED';end if;
 r:=public.gooddiner_welcome_campaign_qa(v,false); token:=r->>'token';
 if token is null or length(token)<>64 then raise exception 'QA_CAMPAIGN_FAILED';end if;
 update gd_private.welcome_qr_campaigns set issued_at=now()-interval '21 days' where restaurant_id=v;
 update gd_private.welcome_program set allocated_slots=499 where singleton;
 insert into auth.users(id,email,created_at,updated_at,email_confirmed_at,raw_user_meta_data)
 values(qr,qr::text||'@gooddiner-qa.invalid',now()-interval '20 days',now(),null,jsonb_build_object('nickname','QA reward QR','gd_marketing_restaurant',v,'gd_marketing_channel','flyer','gd_welcome_campaign',token));
 if not exists(select 1 from gd_private.welcome_qr_signup_proof where user_id=qr and slot_number is null) or (select allocated_slots from gd_private.welcome_program where singleton)<>499 then raise exception 'QA_PRECONFIRMATION_FAILED';end if;
 update auth.users set email_confirmed_at=now()-interval '19 days' where id=qr;
 if not exists(select 1 from gd_private.welcome_qr_signup_proof where user_id=qr and slot_number=500) then raise exception 'QA_SLOT500_FAILED';end if;
 insert into auth.users(id,email,created_at,updated_at,email_confirmed_at,raw_user_meta_data) values
 (full_qr,full_qr::text||'@gooddiner-qa.invalid',now()-interval '20 days',now(),now()-interval '19 days',jsonb_build_object('nickname','QA quota full','gd_marketing_restaurant',v,'gd_marketing_channel','flyer','gd_welcome_campaign',token)),
 (ordinary,ordinary::text||'@gooddiner-qa.invalid',now()-interval '20 days',now(),now()-interval '19 days',jsonb_build_object('nickname','QA ordinary')),
 (historic,historic::text||'@gooddiner-qa.invalid',now()-interval '40 days',now(),now()-interval '39 days',jsonb_build_object('nickname','QA historic'));
 if not exists(select 1 from gd_private.welcome_qr_signup_proof where user_id=full_qr and slot_number is null) or (select allocated_slots from gd_private.welcome_program where singleton)<>500 then raise exception 'QA_SLOT501_FAILED';end if;
 if exists(select 1 from gd_private.welcome_qr_signup_proof where user_id in (ordinary,historic)) or exists(select 1 from auth.users where id in (qr,full_qr) and raw_user_meta_data ? 'gd_welcome_campaign') then raise exception 'QA_ATTRIBUTION_FAILED';end if;
 update auth.users set raw_user_meta_data=raw_user_meta_data||jsonb_build_object('gd_welcome_campaign',token) where id=ordinary;
 if exists(select 1 from auth.users where id=ordinary and raw_user_meta_data ? 'gd_welcome_campaign') or exists(select 1 from gd_private.welcome_qr_signup_proof where user_id=ordinary) then raise exception 'QA_LATE_METADATA_FAILED';end if;
 if gd_private.welcome_cutover_route(historic)<>'legacy' or gd_private.welcome_cutover_route(qr)<>'new' then raise exception 'QA_COHORT_FAILED';end if;
 foreach u in array array[qr,full_qr,ordinary,historic] loop
  insert into gd_private.review_eligibility(customer_id,adult_verified_at,adult_method,review_consent_at,review_notice_version) values(u,now()-interval '18 days','operator_remote',now()-interval '18 days','review-consent-v1') on conflict(customer_id) do update set adult_verified_at=excluded.adult_verified_at,adult_method=excluded.adult_method,review_consent_at=excluded.review_consent_at,review_notice_version=excluded.review_notice_version;
  sid:=gen_random_uuid();
  insert into auth.sessions(id,user_id,created_at,updated_at,not_after) values(sid,u,now(),now(),now()+interval '1 hour');
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated','session_id',sid)::text,true);
  r:=public.gooddiner_welcome_progress_qa();
  if u=historic then
   if (r->>'available')::boolean is distinct from false then raise exception 'QA_LEGACY_ENROLLED';end if;
  else
   target:=case when u=qr then 5 else 10 end;
   if (r->>'available')::boolean is distinct from true or (r->>'threshold')::int is distinct from target then raise exception 'QA_THRESHOLD_FAILED';end if;
  end if;
 end loop;
 foreach u in array array[qr,ordinary,historic] loop
  select nickname,customer_code into nick,guest from public.profiles where id=u;
  target:=case when u=qr then 5 else 10 end;
  for n in 1..target loop
   at_time:=now()-interval '16 days'+n*interval '1 day';
   insert into gd_private.visit_tokens(customer_id,created_at,expires_at,consumed_at,consumed_by) values(u,at_time-interval '1 minute',at_time+interval '5 minutes',at_time,v) returning id into tid;
   insert into public.visits(token_id,customer_id,restaurant_id,scanned_by,guest_nickname,guest_code,visited_on,checked_in_at,status) values(tid,u,v,m,nick,guest,(at_time at time zone 'Europe/Rome')::date,at_time,'confirmed') returning id into vid;
   insert into public.reviews(visit_id,customer_id,restaurant_id,rater_id,rating,courtesy_score,punctuality_score,behavior_score,comment,status,created_at,published_at)
   values(vid,u,v,m,9,9,9,9,'Synthetic QA review','published',at_time+interval '1 hour',at_time+interval '2 hours');
  end loop;
 end loop;
 if (select count(*) from gd_private.welcome_awards where customer_id=qr and threshold=5 and kind='discount20')<>1 or (select count(*) from gd_private.welcome_awards where customer_id=ordinary and threshold=10 and kind='discount20')<>1 then raise exception 'QA_NEW_AWARD_FAILED';end if;
 if exists(select 1 from public.vouchers where customer_id in (qr,full_qr,ordinary)) or (select count(*) from public.vouchers where customer_id=historic and milestone=10)<>1 or exists(select 1 from gd_private.welcome_awards where customer_id=historic) then raise exception 'QA_EXCLUSIVE_ISSUANCE_FAILED';end if;
 if (select count(*) from gd_private.welcome_award_visits w join gd_private.welcome_awards a on a.id=w.award_id where a.customer_id in (qr,ordinary))<>15 then raise exception 'QA_PROOF_COUNT_FAILED';end if;
 select id into aid from gd_private.welcome_awards where customer_id=qr;
 -- Reward notification derived from an actual matured award, not a mock receipt.
 -- Simulate the subsequent committed read: now() is fixed at transaction start,
 -- while the award trigger uses clock_timestamp(). Adjust only the synthetic award.
 update gd_private.welcome_awards set matured_at=now()-interval '1 second',expires_at=now()-interval '1 second'+interval '60 days' where id=aid;
 if (select count(*) from gd_private.activity_notification_feed(qr) where event_key='welcome-reward:'||aid::text and kind='reward_earned')<>1 then raise exception 'QA_WELCOME_NOTICE_MISSING';end if;
 if exists(select 1 from gd_private.activity_notification_feed(ordinary) where event_key='welcome-reward:'||aid::text) or exists(select 1 from gd_private.activity_notification_feed(m) where event_key='welcome-reward:'||aid::text) then raise exception 'QA_WELCOME_NOTICE_CROSS_ACCOUNT';end if;
 if (select count(*) from gd_private.push_due_events(qr,now()-interval '1 day') where event_key='welcome-reward:'||aid::text)<>1 then raise exception 'QA_WELCOME_PUSH_QUEUE_MISSING';end if;
 if not exists(select 1 from gd_private.activity_notification_feed(historic) where event_key like 'reward:%' and kind='reward_earned') then raise exception 'QA_LEGACY_NOTICE_LOST';end if;
 select id into sid from auth.sessions where user_id=qr limit 1;
 perform set_config('request.jwt.claim.sub',qr::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',qr,'role','authenticated','session_id',sid)::text,true);
 execute 'set local role authenticated';
 r:=public.gooddiner_activity_notifications('read',jsonb_build_array('welcome-reward:'||aid::text));
 execute 'reset role';
 if not exists(select 1 from gd_private.activity_notification_reads where user_id=qr and event_key='welcome-reward:'||aid::text) or exists(select 1 from gd_private.push_due_events(qr,now()-interval '1 day') where event_key='welcome-reward:'||aid::text) then raise exception 'QA_WELCOME_READ_RECEIPT_FAILED';end if;
 -- A different customer cannot claim the QR customer's award.
 select id into sid from auth.sessions where user_id=ordinary limit 1;
 perform set_config('request.jwt.claim.sub',ordinary::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ordinary,'role','authenticated','session_id',sid)::text,true);
 failure:=null;
 begin perform public.gooddiner_welcome_claim_qa(aid,v);exception when others then failure:=sqlerrm;end;
 if failure is distinct from 'WELCOME_UNAVAILABLE' then raise exception 'QA_CROSS_ACCOUNT_CLAIM_FAILED';end if;
 select id into sid from auth.sessions where user_id=qr limit 1;
 perform set_config('request.jwt.claim.sub',qr::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',qr,'role','authenticated','session_id',sid)::text,true);
 r:=public.gooddiner_welcome_claim_qa(aid,v); code:=r->>'code';
 if code is null or code !~ '^GDW-[A-F0-9]{32}$' or (public.gooddiner_welcome_claim_qa(aid,v)->>'code') is distinct from code then raise exception 'QA_CLAIM_FAILED';end if;
 select nickname,customer_code into nick,guest from public.profiles where id=qr;
 at_time:=clock_timestamp();
 insert into gd_private.visit_tokens(customer_id,created_at,expires_at,consumed_at,consumed_by) values(qr,at_time-interval '1 minute',at_time+interval '5 minutes',at_time,v) returning id into tid;
 insert into public.visits(token_id,customer_id,restaurant_id,scanned_by,guest_nickname,guest_code,visited_on,checked_in_at,status) values(tid,qr,v,m,nick,guest,(at_time at time zone 'Europe/Rome')::date,at_time,'confirmed') returning id into vid;
 perform set_config('request.jwt.claim.sub',m::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',m,'role','authenticated','session_id',ms)::text,true);
 r:=public.gooddiner_welcome_redeem_qa(v,vid,code);
 if (r->>'ok')::boolean is distinct from true or (r->>'discount_percent')::int is distinct from 20 then raise exception 'QA_REDEEM_FAILED';end if;
 failure:=null;
 begin perform public.gooddiner_welcome_redeem_qa(v,vid,code);exception when others then failure:=sqlerrm;end;
 if failure is distinct from 'WELCOME_UNAVAILABLE' then raise exception 'QA_DOUBLE_REDEEM_FAILED';end if;
 if exists(select 1 from gd_private.activity_notification_feed(qr) where event_key='welcome-reward:'||aid::text) then raise exception 'QA_REDEEMED_NOTICE_STILL_ACTIVE';end if;
end $test$;
rollback;
select 'QA_WELCOME_HOSTED_LIFECYCLE_AND_NOTICES_PASS' as outcome,
 (select count(*) from auth.users) as auth_users,
 (select count(*) from public.visits) as visits,
 (select count(*) from public.reviews) as reviews,
 (select count(*) from public.vouchers) as legacy_vouchers,
 (select count(*) from gd_private.welcome_awards) as new_awards,
 (select count(*) from gd_private.welcome_accounts) as new_accounts,
 (select count(*) from gd_private.welcome_qr_signup_proof) as proofs,
 (select allocated_slots from gd_private.welcome_program where singleton) as allocated_slots,
 gd_private.welcome_active() as active;
