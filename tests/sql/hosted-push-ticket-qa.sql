-- Verify ticket behavior without any outbound call, using synthetic tokens; rollback.
begin;
do $test$
declare t text:=encode(extensions.gen_random_bytes(32),'hex'); bad text:=encode(extensions.gen_random_bytes(32),'hex'); ok boolean;
begin
 if to_regclass('gd_qa.browser_test_lease') is null or exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid') then raise exception 'QA_ONLY';end if;
 if exists(select 1 from gd_qa.push_dispatch_ticket where expires_at>clock_timestamp()) then raise exception 'QA_TICKET_BUSY';end if;
 insert into gd_qa.push_dispatch_ticket values(true,extensions.digest(t,'sha256'),clock_timestamp()+interval '3 minutes',null) on conflict(singleton) do update set token_digest=excluded.token_digest,expires_at=excluded.expires_at,started_at=null;
 if gd_private.push_worker_authorized(t) then raise exception 'QA_UNCLAIMED_AUTHORIZED';end if;
 execute 'set local role service_role';
 ok:=public.gooddiner_push_worker_begin_qa(bad);if ok then raise exception 'QA_WRONG_TOKEN_ACCEPTED';end if;
 ok:=public.gooddiner_push_worker_begin_qa(t);if not ok then raise exception 'QA_VALID_TOKEN_REJECTED';end if;
 ok:=public.gooddiner_push_worker_begin_qa(t);if ok then raise exception 'QA_TICKET_REPLAY_ACCEPTED';end if;
 execute 'reset role';
 if not gd_private.push_worker_authorized(t) or gd_private.push_worker_authorized(bad) then raise exception 'QA_WORKER_AUTH_MISMATCH';end if;
 update gd_qa.push_dispatch_ticket set expires_at=clock_timestamp()-interval '1 second';
 if gd_private.push_worker_authorized(t) then raise exception 'QA_EXPIRED_AUTHORIZED';end if;
 execute 'set local role service_role';ok:=public.gooddiner_push_worker_begin_qa(t);execute 'reset role';if ok then raise exception 'QA_EXPIRED_TICKET_ACCEPTED';end if;
end $test$;
rollback;
select 'QA_PUSH_TICKET_REGRESSION_PASS' outcome;
