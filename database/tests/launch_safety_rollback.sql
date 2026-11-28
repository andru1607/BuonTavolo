-- Transactional fixture, never persists synthetic reviews or support requests.
do $qa$
declare u uuid:=gen_random_uuid(); m uuid:=gen_random_uuid(); v uuid; source_venue uuid; source_owner uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); b uuid; tok uuid; vi uuid; rv uuid; d date; r jsonb; rejected boolean; n int; x uuid;
begin
 begin
 perform set_config('gooddiner.test_fixture','enabled',true);
 insert into auth.users(id,aud,role,email,raw_user_meta_data,email_confirmed_at,is_anonymous,created_at,updated_at)
 select i,'authenticated','authenticated','qa-launch-'||i||'@example.invalid',jsonb_build_object('nickname','QA launch'),now(),false,now(),now() from unnest(array[u,m,op,source_owner]) i;
 insert into public.restaurants(owner_id,name,city,verified_at) values(m,'QA launch venue','Garda',now()) returning id into v;
 insert into public.restaurants(owner_id,name,city,verified_at) values(source_owner,'QA source venue','Verona',now()) returning id into source_venue;
 insert into gd_private.booking_settings(restaurant_id) values(v) on conflict do nothing;
 insert into gd_studio_private.operators(user_id) values(op);
 insert into gd_private.review_eligibility(customer_id,adult_verified_at,adult_method,adult_operator,review_consent_at,review_notice_version) values(u,now()-interval '3 days','operator_in_person',op,now()-interval '3 days','review-consent-v1');
 d:=(now() at time zone 'Europe/Rome')::date+20;
 update gd_private.booking_settings set enabled=true,online_paused=false,capacity=180,duration_minutes=60,max_party=30,service_windows=jsonb_build_array(jsonb_build_object('day',extract(isodow from d)::int,'from','11:00','to','15:00')) where restaurant_id=v;
 delete from gd_private.booking_day_overrides where restaurant_id=v and day=d;
 perform set_config('request.jwt.claim.sub',u::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 r:=public.gooddiner_bookings('create',jsonb_build_object('restaurant_id',v,'name','QA reputation rollback','starts_at',(d+time '12:00') at time zone 'Europe/Rome','party',2));b:=(r->>'id')::uuid;
 rejected:=false;begin perform public.set_booking_reputation_choice(b,true,'booking-reputation-v1');exception when others then rejected:=sqlerrm='BOOKING_PROFILE_DISABLED';end;if not rejected then raise exception 'QA release not disabled';end if;
 update gd_private.booking_reputation_release set enabled=true,approved_at=now()-interval '3 days',notice_version='booking-reputation-v1';
 update gd_private.reputation_release set enabled=true,approved_at=now()-interval '3 days',approved_notice_version='sharing-v1';
 insert into gd_private.merchant_reputation_rules(restaurant_id,version,accepted_by) values(v,'merchant-reputation-rules-v1',m),(source_venue,'merchant-reputation-rules-v1',source_owner);
 insert into gd_private.reputation_pilot_venues(restaurant_id,admitted_by,evidence) values(v,op,'QA destination training verified'),(source_venue,op,'QA source training verified');
 r:=public.set_booking_reputation_choice(b,true,'booking-reputation-v1');if r->>'allowed'<>'true' then raise exception 'QA grant';end if;
 insert into gd_private.visit_tokens(customer_id,created_at,expires_at,consumed_at,consumed_by) values(u,now()-interval '2 days',now()-interval '2 days'+interval '1 minute',now()-interval '2 days'+interval '30 seconds',source_venue) returning id into tok;
 insert into gd_private.reputation_token_choices(token_id,chosen_at,notice_version) values(tok,now()-interval '2 days','sharing-v1');
 insert into public.visits(token_id,customer_id,restaurant_id,scanned_by,guest_nickname,guest_code,visited_on,checked_in_at) values(tok,u,source_venue,source_owner,'QA guest','GD-QA',d-1,now()-interval '2 days'+interval '30 seconds') returning id into vi;
 insert into public.reviews(visit_id,customer_id,restaurant_id,rater_id,rating,comment,created_at,published_at) values(vi,u,source_venue,source_owner,8,'QA synthetic review',now()-interval '2 days'+interval '1 hour',now()-interval '1 day'+interval '1 hour') returning id into rv;
 rejected:=false;begin perform public.read_booking_reputation(b);exception when others then rejected:=sqlerrm='BOOKING_PROFILE_FORBIDDEN';end;if not rejected then raise exception 'QA unrelated caller allowed';end if;
 perform set_config('request.jwt.claim.sub',m::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',m,'role','authenticated')::text,true);
 delete from gd_private.merchant_reputation_rules where restaurant_id=v;
 rejected:=false;begin perform public.read_booking_reputation(b);exception when others then rejected:=sqlerrm='REGOLE_REPUTAZIONE_DA_ACCETTARE';end;if not rejected then raise exception 'QA merchant rules bypass';end if;
 perform public.gooddiner_merchant_rules(v,true);
 update gd_private.reputation_pilot_venues set revoked_at=now() where restaurant_id=v;
 rejected:=false;begin perform public.read_booking_reputation(b);exception when others then rejected:=sqlerrm='LOCALE_NON_AMMESSO_AL_PILOTA';end;if not rejected then raise exception 'QA removed destination allowed';end if;
 update gd_private.reputation_pilot_venues set revoked_at=null where restaurant_id=v;
 update gd_private.reputation_pilot_venues set revoked_at=now() where restaurant_id=source_venue;
 r:=public.read_booking_reputation(b);if jsonb_array_length(r->'reviews')<>0 then raise exception 'QA removed source allowed';end if;
 update gd_private.reputation_pilot_venues set revoked_at=null where restaurant_id=source_venue;
 update gd_private.booking_reputation_grants set revoked_at=now() where booking_id=b;
 r:=public.read_booking_reputation(b);if r->>'reason'<>'not_authorized' then raise exception 'QA revoked booking';end if;
 update gd_private.booking_reputation_grants set revoked_at=null where booking_id=b;
 update public.restaurants set suspended_at=now() where id=source_venue;
 r:=public.read_booking_reputation(b);if jsonb_array_length(r->'reviews')<>0 then raise exception 'QA suspended source';end if;
 update public.restaurants set suspended_at=null where id=source_venue;
 r:=public.read_booking_reputation(b);if r->>'available'<>'true' or not exists(select 1 from jsonb_array_elements(r->'reviews') a where a->>'rating'='8' and a->>'restaurant'='QA source venue') or exists(select 1 from jsonb_array_elements(r->'reviews') a where a?'comment' or a?'customer_id') then raise exception 'QA projection %',r;end if;
 perform set_config('request.jwt.claim.sub',u::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 r:=public.my_booking_reputation_accesses();if jsonb_array_length(r)<1 then raise exception 'QA audit';end if;
 -- Fresh, shared QR authorizes one read of the already-published source review.
 insert into gd_private.visit_tokens(customer_id,created_at,expires_at,consumed_at,consumed_by) values(u,now()-interval '30 seconds',now()+interval '60 seconds',now()-interval '10 seconds',v) returning id into tok;
 insert into gd_private.reputation_token_choices(token_id,chosen_at,notice_version) values(tok,now()-interval '30 seconds','sharing-v1');
 insert into public.visits(token_id,customer_id,restaurant_id,scanned_by,guest_nickname,guest_code,visited_on,checked_in_at) values(tok,u,v,m,'QA guest','GD-QA',current_date,now()-interval '10 seconds') returning id into vi;
 perform set_config('request.jwt.claim.sub',m::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',m,'role','authenticated')::text,true);
 r:=public.read_shared_dinerpass_reviews(vi);if r->>'available'<>'true' or not exists(select 1 from jsonb_array_elements(r->'reviews') a where a->>'rating'='8' and a->>'restaurant'='QA source venue') or exists(select 1 from jsonb_array_elements(r->'reviews') a where a?'comment' or a?'customer_id') then raise exception 'QA QR projection %',r;end if;
 rejected:=false;begin perform public.read_shared_dinerpass_reviews(vi);exception when others then rejected:=sqlerrm='CONSULTAZIONE_GIA_ESEGUITA';end;if not rejected then raise exception 'QA QR repeat';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 perform public.revoke_dinerpass_sharing();
 perform set_config('request.jwt.claim.sub',m::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',m,'role','authenticated')::text,true);
 r:=public.read_booking_reputation(b);if r->>'reason'<>'not_authorized' then raise exception 'QA global withdrawal';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 r:=public.gooddiner_support('create','{"category":"technical","message":"QA synthetic support request"}');select id into x from gd_private.support_requests where requester_id=u and message='QA synthetic support request';if x is null or not exists(select 1 from jsonb_array_elements(r) a where a->>'id'=x::text) then raise exception 'QA support creation';end if;
 perform set_config('request.jwt.claim.sub',m::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',m,'role','authenticated')::text,true);
 r:=public.gooddiner_support('list','{}');if exists(select 1 from jsonb_array_elements(r) a where a->>'id'=x::text) then raise exception 'QA support cross-account leakage';end if;
 m:=op;
 perform set_config('request.jwt.claim.sub',u::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 if not exists(select 1 from gd_studio_private.operators where user_id=u) then
 rejected:=false;begin perform public.gooddiner_support('operator_list','{}');exception when others then rejected:=sqlerrm='SUPPORT_OPERATOR_FORBIDDEN';end;if not rejected then raise exception 'QA operator authorization failed';end if;
 end if;
 perform set_config('request.jwt.claim.sub',m::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',m,'role','authenticated')::text,true);
 r:=public.gooddiner_support('operator_list','{}');if not exists(select 1 from jsonb_array_elements(r) a where a->>'id'=x::text) then raise exception 'QA operator missing ticket';end if;
 perform public.gooddiner_support('operator_resolve',jsonb_build_object('id',x,'reply','QA operator response'));
 perform set_config('request.jwt.claim.sub',u::text,true);perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 r:=public.gooddiner_support('list','{}');if not exists(select 1 from jsonb_array_elements(r) a where a->>'id'=x::text and a->>'status'='resolved' and a->>'reply'='QA operator response') then raise exception 'QA reply not visible';end if;
 if has_table_privilege('authenticated','gd_private.booking_reputation_grants','SELECT') or has_table_privilege('authenticated','gd_private.support_requests','SELECT') or has_function_privilege('anon','public.read_booking_reputation(uuid)','EXECUTE') then raise exception 'QA exposed private data';end if;
raise exception 'ROLLBACK_LAUNCH_QA'; exception when others then if sqlerrm<>'ROLLBACK_LAUNCH_QA' then raise; end if; end; end $qa$;

