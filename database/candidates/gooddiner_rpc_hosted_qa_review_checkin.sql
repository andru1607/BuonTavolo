-- Hosted QA only. Do not apply to production until the structured-review UI is coordinated.
do $patch$
declare original text; revised text;
begin
 if to_regclass('gd_qa.browser_test_lease') is null then raise exception 'QA_ONLY';end if;
 if exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) then raise exception 'QA_BROWSER_BUSY';end if;
 if md5(pg_get_functiondef('public.publish_guest_review(uuid,integer,text)'::regprocedure))<>'887ab551f78e6de5fdc349a768eeeb3f' or md5(pg_get_functiondef('public.publish_guest_review_criteria(uuid,integer,integer,integer,text)'::regprocedure))<>'b53c5a0bc6fe41b6c116cf9c61fd6450' then raise exception 'REVIEW_BASELINE_CHANGED';end if;
 -- The structured SECURITY DEFINER function retains its internal call; clients cannot bypass the three scores.
 revoke execute on function public.publish_guest_review(uuid,integer,text) from public,anon,authenticated;
 if has_function_privilege('authenticated','public.publish_guest_review(uuid,integer,text)','execute') or not has_function_privilege('authenticated','public.publish_guest_review_criteria(uuid,integer,integer,integer,text)','execute') then raise exception 'REVIEW_ACL_MISMATCH';end if;
 select pg_get_functiondef('public.issue_guest_qr()'::regprocedure) into original;
 if md5(original)<>'8c5b9c608a1cc1d76d711c894bd02f29' then raise exception 'QR_BASELINE_CHANGED';end if;
 revised:=replace(original,'if uid is null or not exists(select 1 from public.profiles p','if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from public.profiles p');
 if revised=original then raise exception 'QR_PATCH_MISMATCH';end if;
 execute revised;
 select pg_get_functiondef('public.checkin_guest(text,uuid)'::regprocedure) into original;
 if md5(original)<>'a52f54b5e95328871696665dfd3f9118' then raise exception 'CHECKIN_BASELINE_CHANGED';end if;
 revised:=replace(original,'if uid is null then raise exception ''LOGIN_RICHIESTO''; end if;','if uid is null or not gd_private.current_user_email_confirmed() then raise exception ''LOGIN_RICHIESTO''; end if;');
 revised:=replace(revised,'if not found then raise exception ''PROFILO_CLIENTE_NON_VALIDO''; end if;','if not found or member_row.id=uid or not exists(select 1 from auth.users a where a.id=member_row.id and a.email_confirmed_at is not null and not coalesce(a.is_anonymous,false) and a.deleted_at is null and (a.banned_until is null or a.banned_until<=now())) then raise exception ''PROFILO_CLIENTE_NON_VALIDO''; end if;');
 if revised=original or not revised like '%member_row.id=uid%' then raise exception 'CHECKIN_PATCH_MISMATCH';end if;
 execute revised;
end $patch$;
