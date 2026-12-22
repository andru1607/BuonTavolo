-- Hosted QA only. Align welcome eligibility with the authoritative consent policy.
do $patch$
declare original text; revised text;
begin
 if to_regclass('gd_qa.browser_test_lease') is null then raise exception 'WELCOME_HOSTED_QA_ONLY';end if;
 if exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) then raise exception 'QA_BROWSER_BUSY';end if;
 if gd_private.welcome_active() then raise exception 'WELCOME_NOT_DORMANT';end if;
 select pg_get_functiondef('gd_private.welcome_customer_ok(uuid)'::regprocedure) into original;
 if md5(original)<>'939348fb6a2fa2434e34dbfce20b75ab' then raise exception 'WELCOME_CONSENT_BASELINE_CHANGED';end if;
 revised:=replace(original,
 $old$e.adult_verified_at is not null and e.review_consent_at is not null$old$,
 $new$e.adult_verified_at is not null and e.review_consent_at is not null and gd_private.review_eligible(u)$new$);
 if revised=original then raise exception 'WELCOME_CONSENT_PATCH_MISMATCH';end if;
 execute revised;
end $patch$;
