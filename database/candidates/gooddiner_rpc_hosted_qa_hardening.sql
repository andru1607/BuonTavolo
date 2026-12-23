-- GoodDiner hosted QA only. Apply after fingerprint checks; do not activate any feature.
do $patch$
declare original text; revised text;
begin
 if to_regclass('gd_qa.browser_test_lease') is null then raise exception 'QA_ONLY';end if;
 if exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) then raise exception 'QA_BROWSER_BUSY';end if;
 select pg_get_functiondef('public.set_my_review_consent(boolean,text)'::regprocedure) into original;
 if md5(original)<>'9b31cbb263dbf799f01790de448327a1' then raise exception 'CONSENT_BASELINE_CHANGED';end if;
 revised:=replace(original,
 $old$where customer_id=uid and review_consent_at is null;$old$,
 $new$where customer_id=uid and (review_consent_at is null or review_notice_version is distinct from p_notice_version);$new$);
 if revised=original then raise exception 'CONSENT_PATCH_MISMATCH';end if;
 execute revised;
 select pg_get_functiondef('public.issue_guest_qr()'::regprocedure) into original;
 if md5(original)<>'014b683836257205ac805da1f527d355' then raise exception 'QR_BASELINE_CHANGED';end if;
 revised:=replace(original,
 $old$  -- Simple per-user throttling; production also needs network CAPTCHA/rate limits.$old$,
 $new$  -- Serialize quota checks across simultaneous QR requests for the same customer.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gooddiner-qr-quota:'||uid::text,0));
  -- Per-user quota; infrastructure rate limits remain a separate control.$new$);
 if revised=original then raise exception 'QR_PATCH_MISMATCH';end if;
 execute revised;
 select pg_get_functiondef('gd_private.current_user_email_confirmed()'::regprocedure) into original;
 if md5(original)<>'1c0835977c3044aa10f5351e050e4a7f' then raise exception 'EMAIL_GATE_BASELINE_CHANGED';end if;
 revised:=replace(original,
 $old$      and u.is_anonymous is false$old$,
 $new$      and u.is_anonymous is false
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=now())$new$);
 if revised=original then raise exception 'EMAIL_GATE_PATCH_MISMATCH';end if;
 execute revised;
end $patch$;
