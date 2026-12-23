-- QA only: link reward notifications and verified historical route.
-- No activation, new grants, scheduling or network requests.
do $patch$
declare original text; revised text;
begin
 if to_regclass('gd_qa.browser_test_lease') is null then raise exception 'QA_ONLY'; end if;
 if exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) or exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid') then raise exception 'QA_NOT_ISOLATED'; end if;
 if not exists(select 1 from gd_private.welcome_program where singleton and not enabled and starts_at='infinity') then raise exception 'QA_NOT_DORMANT';end if;
 select pg_get_functiondef('gd_private.activity_notification_feed(uuid)'::regprocedure) into original;
 if md5(original) is distinct from '6ecce15011c42f38ea2a12f49fe35ae0' then raise exception 'QA_FEED_BASELINE_CHANGED';end if;
 revised:=replace(original,
 $old$ union all select 'dispute:'||d.id::text$old$,
 $new$ union all select 'welcome-reward:'||w.id::text,'reward_earned',w.matured_at from gd_private.welcome_awards w where w.customer_id=p_uid and gd_private.welcome_active() and w.expires_at>now() and w.redeemed_at is null and gd_private.welcome_proof_valid(w.id)
 union all select 'dispute:'||d.id::text$new$);
 if original=revised then raise exception 'QA_FEED_PATCH_MISSING';end if;
 execute revised;
 select pg_get_functiondef('public.gooddiner_welcome_progress_qa()'::regprocedure) into original;
 revised:=replace(original,
 $old$if not gd_private.welcome_enroll(u) then return jsonb_build_object('available',false);end if;$old$,
 $new$if not gd_private.welcome_enroll(u) then
  if gd_private.welcome_active() and gd_private.welcome_cutover_route(u)='legacy' then return jsonb_build_object('available',false,'legacy',true);end if;
  return jsonb_build_object('available',false);
 end if;$new$);
 if original=revised then raise exception 'QA_PROGRESS_PATCH_MISSING';end if;
 execute revised;
 if has_function_privilege('authenticated','public.gooddiner_welcome_progress_qa()','execute') or has_function_privilege('anon','public.gooddiner_welcome_progress_qa()','execute') or has_function_privilege('authenticated','gd_private.activity_notification_feed(uuid)','execute') or has_function_privilege('anon','gd_private.activity_notification_feed(uuid)','execute') then raise exception 'QA_ACL_CHANGED';end if;
end $patch$;
