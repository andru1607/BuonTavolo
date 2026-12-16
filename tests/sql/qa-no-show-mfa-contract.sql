-- QA ONLY. Run after exact no-show candidate, using synthetic Auth claims.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() <> 'gooddiner_qa' THEN RAISE EXCEPTION 'QA database only'; END IF; END $$;
SELECT public.qa_assert(NOT has_function_privilege('anon','public.gooddiner_bookings(text,jsonb)','EXECUTE'),'anonymous booking RPC denied');
SELECT public.qa_assert((SELECT no_show_feedback_at IS NOT NULL FROM gd_private.bookings WHERE id='40000000-0000-4000-8000-000000000003'),'historical feedback retained at cutover');
SET ROLE authenticated;
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000001',false);
SELECT public.gooddiner_bookings('no_show','{"id":"40000000-0000-4000-8000-000000000001","without_notice":true}');
SELECT public.gooddiner_bookings('no_show','{"id":"40000000-0000-4000-8000-000000000002","without_notice":false}');
SELECT public.qa_expect_error($q$SELECT public.gooddiner_bookings('no_show','{"id":"40000000-0000-4000-8000-000000000004","without_notice":true}')$q$,'BOOKING_INVALID_STATUS','future booking cannot be marked absent');
SELECT public.qa_expect_error($q$SELECT public.gooddiner_bookings('no_show','{"id":"40000000-0000-4000-8000-000000000005","without_notice":true}')$q$,'ROOM_ALREADY_ARRIVED','arrived customer cannot be marked absent');
SELECT public.qa_expect_error($q$SELECT public.gooddiner_bookings('no_show','{"id":"40000000-0000-4000-8000-000000000006"}')$q$,'NO_SHOW_REASON_REQUIRED','explicit factual reason required');
RESET ROLE;
SELECT public.qa_assert((SELECT status='no_show' AND no_show_without_notice IS TRUE AND no_show_feedback_at IS NULL FROM gd_private.bookings WHERE id='40000000-0000-4000-8000-000000000001'),'unwarned absence without new score');
SELECT public.qa_assert((SELECT status='no_show' AND no_show_without_notice IS FALSE AND no_show_feedback_at IS NULL FROM gd_private.bookings WHERE id='40000000-0000-4000-8000-000000000002'),'warned absence without new score');
SET ROLE authenticated;
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000003',false);
SELECT public.qa_expect_error($q$SELECT public.gooddiner_bookings('no_show','{"id":"40000000-0000-4000-8000-000000000006","without_notice":true}')$q$,'BOOKING_FORBIDDEN','other account cannot mark absence');
SELECT public.qa_expect_error($q$SELECT public.gooddiner_no_show_feedback('contest','{"booking_id":"40000000-0000-4000-8000-000000000001","reason":"Contestazione sintetica"}')$q$,'CONTESTAZIONE_NON_VALIDA','other account cannot contest');
RESET ROLE;
-- Install two exact MFA candidate definitions, not the other ten RPCs.
CREATE OR REPLACE FUNCTION public.gooddiner_no_show_feedback(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); bid uuid; note text; decision text; row_b gd_private.bookings%rowtype;
begin
 if uid is null or not gd_private.current_user_email_confirmed() then raise exception 'LOGIN_RICHIESTO';end if;
 if p_action='contest' then
  bid:=(p_payload->>'booking_id')::uuid;note:=btrim(coalesce(p_payload->>'reason',''));
  if char_length(note) not between 10 and 500 then raise exception 'MOTIVAZIONE_RICHIESTA';end if;
  select * into row_b from gd_private.bookings where id=bid and customer_id=uid and status='no_show' for update;
  if not found or row_b.no_show_dispute_at is not null or row_b.updated_at<=now()-interval '12 months' then raise exception 'CONTESTAZIONE_NON_VALIDA';end if;
  update gd_private.bookings set no_show_dispute_at=clock_timestamp(),no_show_dispute_reason=note where id=bid;
  return jsonb_build_object('ok',true);
 elsif p_action in ('operator_list','operator_resolve') then
  if not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if coalesce(auth.jwt()->>'aal','') <> 'aal2' then raise exception 'MFA_OPERATORE_RICHIESTA';end if;
  if p_action='operator_resolve' then
   bid:=(p_payload->>'booking_id')::uuid;note:=btrim(coalesce(p_payload->>'note',''));decision:=p_payload->>'decision';
   if decision is null or decision not in ('keep','remove') or char_length(note) not between 10 and 500 then raise exception 'MOTIVAZIONE_RICHIESTA';end if;
   update gd_private.bookings set no_show_resolved=decision,no_show_resolution_note=note,no_show_resolved_at=clock_timestamp(),no_show_operator=uid where id=bid and status='no_show' and no_show_dispute_at is not null and no_show_resolved is null;
   if not found then raise exception 'CONTESTAZIONE_NON_VALIDA';end if;
  end if;
  return coalesce((select jsonb_agg(to_jsonb(q)) from (select b.id,r.name as restaurant,b.starts_at,b.no_show_without_notice,b.no_show_feedback_at,b.no_show_dispute_at,b.no_show_dispute_reason from gd_private.bookings b join public.restaurants r on r.id=b.restaurant_id where b.no_show_dispute_at is not null and b.no_show_resolved is null order by b.no_show_dispute_at limit 100) q),'[]'::jsonb);
 else raise exception 'AZIONE_NON_VALIDA';end if;
end $function$;

CREATE OR REPLACE FUNCTION public.gooddiner_privacy_operator_queue()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=auth.uid()) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if coalesce(auth.jwt()->>'aal','') <> 'aal2' then raise exception 'MFA_OPERATORE_RICHIESTA';end if;
 return jsonb_build_object('pending',(select count(*) from public.privacy_requests where status in ('received','in_review')),'items',coalesce((select jsonb_agg(to_jsonb(q)) from (select r.id,r.request_kind,r.status,r.created_at,r.created_at+interval '1 month' as initial_due_at,r.created_at+interval '1 month'<=now() as due_or_overdue,r.details from public.privacy_requests r where r.status in ('received','in_review') order by r.created_at,r.id limit 100) q),'[]'::jsonb));
end $function$;
SET ROLE authenticated;
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000002',false);
SELECT set_config('gd.qa.aal','aal1',false);
SELECT public.gooddiner_no_show_feedback('contest','{"booking_id":"40000000-0000-4000-8000-000000000001","reason":"Contestazione sintetica"}');
SELECT public.qa_expect_error($q$SELECT public.gooddiner_no_show_feedback('contest','{"booking_id":"40000000-0000-4000-8000-000000000001","reason":"Contestazione duplicata"}')$q$,'CONTESTAZIONE_NON_VALIDA','duplicate contest rejected');
SELECT public.qa_expect_error($q$SELECT public.gooddiner_privacy_operator_queue()$q$,'OPERATORE_NON_AUTORIZZATO','customer has no privacy queue access');
SELECT set_config('gd.qa.aal','aal2',false);
SELECT public.qa_expect_error($q$SELECT public.gooddiner_no_show_feedback('operator_list','{}')$q$,'OPERATORE_NON_AUTORIZZATO','AAL2 alone does not grant operator access');
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000003',false);
SELECT set_config('gd.qa.aal','aal1',false);
SELECT public.qa_expect_error($q$SELECT public.gooddiner_privacy_operator_queue()$q$,'MFA_OPERATORE_RICHIESTA','operator at AAL1 blocked from privacy');
SELECT public.qa_expect_error($q$SELECT public.gooddiner_no_show_feedback('operator_list','{}')$q$,'MFA_OPERATORE_RICHIESTA','operator at AAL1 blocked from contests');
SELECT set_config('gd.qa.aal','',false);
SELECT public.qa_expect_error($q$SELECT public.gooddiner_privacy_operator_queue()$q$,'MFA_OPERATORE_RICHIESTA','missing assurance claim fails closed');
SELECT set_config('gd.qa.aal','aal2',false);
SELECT public.qa_assert((public.gooddiner_privacy_operator_queue()->>'pending')::int=1,'verified operator sees privacy queue');
SELECT public.qa_assert(jsonb_array_length(public.gooddiner_no_show_feedback('operator_list','{}'))=1,'verified operator sees contested absence');
SELECT public.gooddiner_no_show_feedback('operator_resolve','{"booking_id":"40000000-0000-4000-8000-000000000001","decision":"remove","note":"Rettifica sintetica motivata"}');
SELECT public.qa_assert(jsonb_array_length(public.gooddiner_no_show_feedback('operator_list','{}'))=0,'resolved contest leaves queue');
RESET ROLE;
SELECT public.qa_assert((SELECT no_show_resolved='remove' AND no_show_feedback_at IS NULL FROM gd_private.bookings WHERE id='40000000-0000-4000-8000-000000000001'),'human resolution recorded without score');
SELECT public.qa_assert((SELECT no_show_feedback_at IS NOT NULL FROM gd_private.bookings WHERE id='40000000-0000-4000-8000-000000000003'),'legacy feedback remains unchanged');
\echo 'PASS exact no-show migration and two MFA RPCs in synthetic QA; not real Supabase Auth'
