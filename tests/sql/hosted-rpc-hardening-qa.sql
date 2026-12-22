-- Hosted QA only. No delivery, no persistent changes. SQL claims simulated.
begin;
do $test$
declare u uuid; r jsonb; e int; n int; err text; baseline bigint;
begin
 if to_regclass('gd_qa.browser_test_lease') is null then raise exception 'QA_ONLY';end if;
 if exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) then raise exception 'QA_BROWSER_BUSY';end if;
 select p.id into u from public.profiles p where p.role='customer' and gd_private.review_eligible(p.id) and not exists(select 1 from public.restaurants where owner_id=p.id) limit 1;
 if u is null then raise exception 'QA_FIXTURE_MISSING';end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 if not gd_private.current_user_email_confirmed() then raise exception 'QA_BASELINE_ACCOUNT';end if;
 update gd_private.review_eligibility set review_notice_version='qa-obsolete-consent-fixture' where customer_id=u;
 select count(*) into e from gd_private.review_eligibility_events where customer_id=u and event_kind='review_allowed';
 r:=public.set_my_review_consent(true,'review-consent-v1');
 if not gd_private.review_eligible(u) then raise exception 'QA_RECONSENT_FAILED';end if;
 if (select count(*) from gd_private.review_eligibility_events where customer_id=u and event_kind='review_allowed')<>e+1 then raise exception 'QA_RECONSENT_AUDIT_FAILED';end if;
 r:=public.set_my_review_consent(true,'review-consent-v1');
 if (select count(*) from gd_private.review_eligibility_events where customer_id=u and event_kind='review_allowed')<>e+1 then raise exception 'QA_RECONSENT_DUPLICATE_EVENT';end if;
 update auth.users set banned_until=now()+interval '1 hour' where id=u;
 if gd_private.current_user_email_confirmed() then raise exception 'QA_BANNED_ACCOUNT_ACCEPTED';end if;
 err:=null;begin perform public.gooddiner_email_preferences(null);exception when others then err:=sqlerrm;end;
 if err is distinct from 'LOGIN_RICHIESTO' then raise exception 'QA_BANNED_RPC_ACCEPTED';end if;
 update auth.users set banned_until=now()-interval '1 hour' where id=u;
 if not gd_private.current_user_email_confirmed() then raise exception 'QA_EXPIRED_BAN_REJECTED';end if;
 update auth.users set deleted_at=now() where id=u;
 if gd_private.current_user_email_confirmed() then raise exception 'QA_DELETED_ACCOUNT_ACCEPTED';end if;
 update auth.users set deleted_at=null,banned_until=null where id=u;
 if not gd_private.current_user_email_confirmed() then raise exception 'QA_ACTIVE_ACCOUNT_REJECTED';end if;
 select count(*) into baseline from gd_private.visit_tokens where customer_id=u and created_at>now()-interval '1 minute';
 if baseline<>0 then raise exception 'QA_RECENT_TOKENS_EXIST';end if;
 for n in 1..5 loop perform public.issue_guest_qr();end loop;
 err:=null;begin perform public.issue_guest_qr();exception when others then err:=sqlerrm;end;
 if err is distinct from 'TROPPE_RICHIESTE_QR' then raise exception 'QA_QR_QUOTA_FAILED';end if;
 if (select count(*) from gd_private.visit_tokens where customer_id=u and created_at>now()-interval '1 minute')<>5 then raise exception 'QA_QR_COUNT_FAILED';end if;
 if not exists(select 1 from pg_locks where pid=pg_backend_pid() and locktype='advisory' and granted) then raise exception 'QA_QR_LOCK_MISSING';end if;
end $test$;
rollback;
select 'QA_RPC_HARDENING_PASS' as outcome,(select count(*) from gd_private.review_eligibility where review_notice_version='qa-obsolete-consent-fixture') as stale_fixture_rows;
