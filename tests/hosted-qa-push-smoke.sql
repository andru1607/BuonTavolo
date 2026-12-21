begin;
do $qa$
declare ca uuid; cb uuid; result jsonb; payload jsonb; ep text:='https://fcm.googleapis.com/fcm/send/QA-SYNTHETIC-NOT-A-REAL-DEVICE';
begin
 if not exists(select 1 from pg_trigger where tgname='gd_qa_block_external_signup' and tgenabled='O') or exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid') or exists(select 1 from pg_extension where extname in ('pg_net','pg_cron')) or exists(select 1 from gd_private.push_devices) or exists(select 1 from vault.secrets) then raise exception 'QA_ONLY_NO_NETWORK';end if;
 if gd_private.dispatch_gooddiner_push() is not null then raise exception 'FAIL_DISPATCH';end if;
 if gd_private.push_worker_authorized(repeat('0',64)) then raise exception 'FAIL_WORKER_AUTH';end if;
 select id into strict ca from auth.users where email='customer-a@gooddiner-qa.invalid';
 select id into strict cb from auth.users where email='customer-b@gooddiner-qa.invalid';
 update gd_private.push_settings set public_key='B'||repeat('A',86),worker_last_at=now() where singleton;
 payload:=jsonb_build_object('endpoint',ep,'keys',jsonb_build_object('p256dh','B'||repeat('A',86),'auth',repeat('A',22)));
 perform set_config('request.jwt.claim.sub',ca::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 begin
  perform public.gooddiner_push_device('subscribe',jsonb_set(payload,'{endpoint}','"https://example.invalid/qa"'));raise exception 'FAIL_ENDPOINT';
 exception when raise_exception then if sqlerrm<>'SOTTOSCRIZIONE_NON_VALIDA' then raise;end if;end;
 result:=public.gooddiner_push_device('subscribe',payload);
 if result->>'subscribed'<>'true' or (result->>'devices')::int<>1 then raise exception 'FAIL_SUBSCRIBE';end if;
 result:=public.gooddiner_push_device('test',payload);
 if result->>'test_pending'<>'true' then raise exception 'FAIL_TEST_REQUEST';end if;
 begin
  perform public.gooddiner_push_device('test',payload);raise exception 'FAIL_RATE_LIMIT';
 exception when raise_exception then if sqlerrm<>'TEST_NON_DISPONIBILE' then raise;end if;end;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',cb::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',cb,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 begin
  perform public.gooddiner_push_device('subscribe',payload);raise exception 'FAIL_CROSS_ACCOUNT';
 exception when raise_exception then if sqlerrm<>'DISPOSITIVO_ALTRO_ACCOUNT' then raise;end if;end;
 result:=public.gooddiner_push_device('unsubscribe',payload);
 if result->>'subscribed'<>'false' then raise exception 'FAIL_OTHER_STATUS';end if;
 execute 'reset role';
 if not exists(select 1 from gd_private.push_devices where user_id=ca and endpoint=ep) then raise exception 'FAIL_OTHER_UNSUBSCRIBE';end if;
 perform set_config('request.jwt.claim.sub',ca::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'role','authenticated','aal','aal1')::text,true);
 execute 'set local role authenticated';
 result:=public.gooddiner_push_device('unsubscribe',payload);
 if result->>'subscribed'<>'false' or (result->>'devices')::int<>0 then raise exception 'FAIL_UNSUBSCRIBE';end if;
 execute 'reset role';
end $qa$;
rollback;
select 'PASS' as dispatch_disabled,'PASS' as invalid_worker_denied,'PASS' as invalid_endpoint_denied,'PASS' as synthetic_subscription,'PASS' as request_queued,'PASS' as rate_limit,'PASS' as cross_account_denied,'PASS' as other_unsubscribe_denied,'PASS' as owner_unsubscribe,(select count(*) from gd_private.push_devices) as devices_after_rollback,(select count(*) from gd_private.push_delivery_receipts) as receipts;