-- Hosted QA only. Synthetic claims, no persistent changes, no HTTP.
begin;
do $guard$
declare m uuid; v uuid; u uuid; other uuid; tok uuid; visit uuid; review_id uuid; err text; at_time timestamptz;
begin
 if to_regclass('gd_qa.browser_test_lease') is null then raise exception 'QA_ONLY';end if;
 if exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) then raise exception 'QA_BROWSER_BUSY';end if;
 if has_function_privilege('authenticated','public.publish_guest_review(uuid,integer,text)','execute') or not has_function_privilege('authenticated','public.publish_guest_review_criteria(uuid,integer,integer,integer,text)','execute') then raise exception 'QA_REVIEW_ACL';end if;
 select p.id into u from public.profiles p where p.role='customer' and gd_private.review_eligible(p.id,now()-interval '1 day') and not exists(select 1 from public.restaurants where owner_id=p.id) limit 1;
 select r.owner_id,r.id into m,v from public.restaurants r join gd_private.merchant_licenses l on l.restaurant_id=r.id join auth.users a on a.id=r.owner_id where r.verified_at is not null and r.suspended_at is null and l.status in ('trialing','active') and l.active_until>now() and a.email_confirmed_at is not null limit 1;
 select owner_id into other from public.restaurants where owner_id<>m and verified_at is not null and suspended_at is null limit 1;
 if u is null or m is null or other is null then raise exception 'QA_FIXTURE_MISSING';end if;
 -- Create an unused historical visit in a rolled-back transaction.
 select x into at_time from generate_series(now()-interval '1 day',now()-interval '14 days',-interval '1 day') x where gd_private.review_eligible(u,x) and not exists(select 1 from public.visits z where z.customer_id=u and z.restaurant_id=v and z.visited_on=(x at time zone 'Europe/Rome')::date) limit 1;
 if at_time is null then raise exception 'QA_NO_UNUSED_VISIT_DAY';end if;
 insert into gd_private.visit_tokens(customer_id,created_at,expires_at,consumed_at,consumed_by) values(u,at_time-interval '1 minute',at_time+interval '5 minutes',at_time,v) returning id into tok;
 insert into public.visits(token_id,customer_id,restaurant_id,scanned_by,guest_nickname,guest_code,visited_on,checked_in_at,status) select tok,u,v,m,p.nickname,p.customer_code,(at_time at time zone 'Europe/Rome')::date,at_time,'confirmed' from public.profiles p where p.id=u returning id into visit;
 perform set_config('qa.review_fixture',jsonb_build_object('merchant',m,'venue',v,'customer',u,'other',other,'visit',visit)::text,true);
end $guard$;
set local role authenticated;
do $test$
declare f jsonb:=current_setting('qa.review_fixture')::jsonb; m uuid;u uuid;other uuid;v uuid;visit uuid;rid uuid;err text;
begin
 m:=(f->>'merchant')::uuid;u:=(f->>'customer')::uuid;other:=(f->>'other')::uuid;v:=(f->>'venue')::uuid;visit:=(f->>'visit')::uuid;
 perform set_config('request.jwt.claim.sub',other::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',other,'role','authenticated')::text,true);
 err:=null;begin perform public.publish_guest_review_criteria(visit,8,9,7,'QA synthetic review');exception when others then err:=sqlerrm;end;
 if err is distinct from 'RISTORANTE_NON_AUTORIZZATO' then raise exception 'QA_CROSS_MERCHANT_REVIEW: %',err;end if;
 perform set_config('request.jwt.claim.sub',m::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',m,'role','authenticated')::text,true);
 begin perform public.publish_guest_review(visit,8,'QA synthetic review');raise exception 'QA_LEGACY_BYPASS';exception when insufficient_privilege then null;end;
 err:=null;begin perform public.publish_guest_review_criteria(visit,8,null,7,'QA synthetic review');exception when others then err:=sqlerrm;end;
 if err is distinct from 'RECENSIONE_NON_VALIDA' then raise exception 'QA_MISSING_CRITERION: %',err;end if;
 rid:=public.publish_guest_review_criteria(visit,8,9,7,'QA synthetic review');
 perform set_config('qa.review_id',rid::text,true);
 err:=null;begin perform public.publish_guest_review_criteria(visit,8,9,7,'QA synthetic review');exception when others then err:=sqlerrm;end;
 if err is distinct from 'VISITA_GIA_RECENSITA' then raise exception 'QA_DUPLICATE_REVIEW: %',err;end if;
end $test$;
reset role;
do $verify$
declare f jsonb:=current_setting('qa.review_fixture')::jsonb; u uuid:=(f->>'customer')::uuid;m uuid:=(f->>'merchant')::uuid;v uuid:=(f->>'venue')::uuid;rid uuid:=current_setting('qa.review_id')::uuid;tok uuid;err text;
begin
 if not exists(select 1 from public.reviews where id=rid and rating=8 and courtesy_score=8 and punctuality_score=9 and behavior_score=7) then raise exception 'QA_SCORE_PERSISTENCE';end if;
 update auth.users set banned_until=now()+interval '1 hour' where id=u;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 err:=null;begin perform public.issue_guest_qr();exception when others then err:=sqlerrm;end;
 if err is distinct from 'ACCESSO_CLIENTE_RICHIESTO' then raise exception 'QA_BANNED_QR: %',err;end if;
 insert into gd_private.visit_tokens(customer_id) values(u) returning id into tok;
 perform set_config('request.jwt.claim.sub',m::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',m,'role','authenticated')::text,true);
 err:=null;begin perform public.checkin_guest('GD1:'||tok::text,v);exception when others then err:=sqlerrm;end;
 if err is distinct from 'PROFILO_CLIENTE_NON_VALIDO' then raise exception 'QA_BANNED_CHECKIN: %',err;end if;
 if exists(select 1 from gd_private.visit_tokens where id=tok and consumed_at is not null) then raise exception 'QA_REJECTED_TOKEN_CONSUMED';end if;
end $verify$;
rollback;
select 'QA_REVIEW_CHECKIN_PASS' as outcome;
