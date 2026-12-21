-- Synthetic QA: no SMTP or external invocation; always rollback.
begin;
set local lock_timeout='3s';
do $qa$
declare ca uuid; ma uuid; ra uuid; bid uuid; slot timestamptz; q1 jsonb; q2 jsonb;
begin
 if not exists(select 1 from pg_trigger where tgname='gd_qa_block_external_signup' and tgenabled='O')
 or (select count(*) from auth.users)<>5 or exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid')
 or exists(select 1 from auth.sessions) or not exists(select 1 from gd_private.booking_email_settings where singleton and not enabled)
 or exists(select 1 from gd_private.booking_email_outbox) then raise exception 'SYNTHETIC_QA_DISABLED_OUTBOX_REQUIRED';end if;
 select id into strict ca from auth.users where email='customer-b@gooddiner-qa.invalid';
 select id into strict ma from auth.users where email='merchant-a@gooddiner-qa.invalid';
 select id into strict ra from public.restaurants where owner_id=ma;
 select min(t) into slot from generate_series(date_trunc('hour',now())+interval '4 hours',now()+interval '10 days',interval '15 minutes') t where gd_private.booking_remaining(ra,t,null)>=4;
 if slot is null then raise exception 'QA_SLOT_UNAVAILABLE';end if;
 if public.gooddiner_booking_email_claim() is not null then raise exception 'FAIL_DISABLED';end if;
 if exists(select 1 from unnest(array['anon','authenticated']) r where has_function_privilege(r,'public.gooddiner_booking_email_claim()','EXECUTE')) then raise exception 'FAIL_CLAIM_PRIVILEGE';end if;
 update gd_private.booking_email_settings set enabled=true,enabled_at=now() where singleton;
 insert into gd_private.bookings(restaurant_id,customer_id,booking_name,starts_at,party,status,source) values(ra,ca,'QA synthetic exact booking',slot,4,'confirmed','online') returning id into bid;
 if (select count(*) from gd_private.booking_email_outbox where booking_id=bid and state='queued')<>2 then raise exception 'FAIL_ENQUEUE';end if;
 q1:=public.gooddiner_booking_email_claim();q2:=public.gooddiner_booking_email_claim();
 if q1 is null or q2 is null or q1->>'booking_id' is distinct from bid::text or q2->>'booking_id' is distinct from bid::text or q1->>'restaurant_id' is distinct from ra::text or q2->>'restaurant_id' is distinct from ra::text then raise exception 'FAIL_EXACT_ID';end if;
 if q1->>'audience'=q2->>'audience' or not ((q1->>'email'='customer-b@gooddiner-qa.invalid' and q2->>'email'='merchant-a@gooddiner-qa.invalid') or (q2->>'email'='customer-b@gooddiner-qa.invalid' and q1->>'email'='merchant-a@gooddiner-qa.invalid')) then raise exception 'FAIL_RECIPIENT';end if;
 if public.gooddiner_booking_email_ack((q1->>'id')::uuid,gen_random_uuid(),'failed') then raise exception 'FAIL_WRONG_LEASE';end if;
 if not public.gooddiner_booking_email_ack((q1->>'id')::uuid,(q1->>'lease')::uuid,'failed') or not public.gooddiner_booking_email_ack((q2->>'id')::uuid,(q2->>'lease')::uuid,'failed') then raise exception 'FAIL_ACK';end if;
 if public.gooddiner_booking_email_claim() is not null then raise exception 'FAIL_DUPLICATE';end if;
end $qa$;
rollback;
select 'PASS' as disabled,'PASS' as roles,'PASS' as enqueue,'PASS' as exact_booking_and_venue,'PASS' as recipients,'PASS' as wrong_lease,'PASS' as ack,'PASS' as no_duplicate,(select enabled from gd_private.booking_email_settings where singleton) as enabled_after,(select count(*) from gd_private.booking_email_outbox) as rows_after;
