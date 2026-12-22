-- Hosted QA only; no persistent consent change.
begin;
do $test$
declare u uuid;
begin
 if to_regclass('gd_qa.browser_test_lease') is null then raise exception 'QA_ONLY';end if;
 if exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) then raise exception 'QA_BROWSER_BUSY';end if;
 if gd_private.welcome_active() then raise exception 'QA_NOT_DORMANT';end if;
 select p.id into u from public.profiles p where p.role='customer' and gd_private.welcome_customer_ok(p.id) and gd_private.review_eligible(p.id) limit 1;
 if u is null then raise exception 'QA_FIXTURE_MISSING';end if;
 update gd_private.review_eligibility set review_notice_version='qa-obsolete-consent-fixture' where customer_id=u;
 if gd_private.review_eligible(u) or gd_private.welcome_customer_ok(u) then raise exception 'QA_STALE_CONSENT_ACCEPTED';end if;
 update gd_private.review_eligibility set review_notice_version='review-consent-v1' where customer_id=u;
 if not gd_private.review_eligible(u) or not gd_private.welcome_customer_ok(u) then raise exception 'QA_VALID_CONSENT_REJECTED';end if;
 update gd_private.review_eligibility set review_consent_at=null,review_notice_version=null where customer_id=u;
 if gd_private.welcome_customer_ok(u) then raise exception 'QA_WITHDRAWAL_ACCEPTED';end if;
end $test$;
rollback;
select 'QA_WELCOME_CONSENT_PASS' as outcome,(select count(*) from gd_private.review_eligibility where review_notice_version='qa-obsolete-consent-fixture') as stale_fixture_rows;
