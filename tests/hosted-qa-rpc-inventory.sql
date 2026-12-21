begin;
do $guard$ begin
if not exists(select 1 from pg_trigger where tgname='gd_qa_block_external_signup' and tgenabled='O') or (select count(*) from auth.users)<>5 or exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid' or coalesce(encrypted_password,'')<>'') or exists(select 1 from auth.sessions) then raise exception 'QA_ONLY'; end if;
end $guard$;
create temp table gd_rpc_audit(name text primary key,passed boolean,detail text) on commit drop;
do $test$
declare r record; got jsonb; message text; ok boolean; n int;
begin
 select count(*) into n from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.prosecdef and has_function_privilege('authenticated',p.oid,'execute');
 if n<>44 then raise exception 'INVENTORY_DRIFT';end if;
 for r in select * from (values ('checkin_guest','select to_jsonb(public.checkin_guest(''GD1:00000000-0000-4000-8000-000000000001'',''5928c530-1548-4253-9f2c-9fb11b66713a''::uuid))','LOGIN_RICHIESTO'),
('get_my_merchant_license','select to_jsonb(public.get_my_merchant_license(''5928c530-1548-4253-9f2c-9fb11b66713a''::uuid))','RISTORANTE_NON_AUTORIZZATO'),
('gooddiner_activity_notifications','select to_jsonb(public.gooddiner_activity_notifications(''list'',''[]''))','LOGIN_RICHIESTO'),
('gooddiner_ai_moderation_quota','select to_jsonb(public.gooddiner_ai_moderation_quota())','OPERATORE_NON_AUTORIZZATO'),
('gooddiner_email_campaigns','select to_jsonb(public.gooddiner_email_campaigns(''list'',''{}''::jsonb))','OPERATORE_NON_AUTORIZZATO'),
('gooddiner_email_preferences','select to_jsonb(public.gooddiner_email_preferences(null))','LOGIN_RICHIESTO'),
('gooddiner_export_private','select to_jsonb(public.gooddiner_export_private(''bookings'',0))','LOGIN_RICHIESTO'),
('gooddiner_merchant_rules','select to_jsonb(public.gooddiner_merchant_rules(''5928c530-1548-4253-9f2c-9fb11b66713a''::uuid,false))','RISTORANTE_NON_AUTORIZZATO'),
('gooddiner_no_show_feedback','select to_jsonb(public.gooddiner_no_show_feedback(''operator_list'',''{}''::jsonb))','LOGIN_RICHIESTO'),
('gooddiner_operator_restaurants','select to_jsonb(public.gooddiner_operator_restaurants(''list'',''{}''::jsonb))','OPERATORE_NON_AUTORIZZATO'),
('gooddiner_privacy_operator_queue','select to_jsonb(public.gooddiner_privacy_operator_queue())','OPERATORE_NON_AUTORIZZATO'),
('gooddiner_push_device','select to_jsonb(public.gooddiner_push_device(''list'',''{}''::jsonb))','LOGIN_RICHIESTO'),
('gooddiner_reputation_pilot','select to_jsonb(public.gooddiner_reputation_pilot(''list'',''{}''::jsonb))','OPERATORE_NON_AUTORIZZATO'),
('gooddiner_retention_hold','select to_jsonb(public.gooddiner_retention_hold(''booking'',''fixture'',''Motivazione sintetica'',now()+interval ''1 day''))','OPERATORE_NON_AUTORIZZATO'),
('gooddiner_review_moderation','select to_jsonb(public.gooddiner_review_moderation(''list'',''{}''::jsonb))','OPERATORE_NON_AUTORIZZATO'),
('gooddiner_stop_reputation','select to_jsonb(public.gooddiner_stop_reputation(''Motivazione sintetica''))','OPERATORE_NON_AUTORIZZATO'),
('gooddiner_support','select to_jsonb(public.gooddiner_support(''operator_list'',''{}''::jsonb))','SUPPORT_LOGIN_REQUIRED'),
('gooddiner_venue_page','select to_jsonb(public.gooddiner_venue_page(''5928c530-1548-4253-9f2c-9fb11b66713a''::uuid,''manage'',''{}''::jsonb))','LOGIN_RICHIESTO'),
('gooddiner_venue_reviews','select to_jsonb(public.gooddiner_venue_reviews(''mine'',''{}''::jsonb))','LOGIN_RICHIESTO'),
('issue_guest_qr','select to_jsonb(public.issue_guest_qr())','ACCESSO_CLIENTE_RICHIESTO'),
('issue_shared_dinerpass_qr','select to_jsonb(public.issue_shared_dinerpass_qr())','CONDIVISIONE_NON_ATTIVA'),
('marketing_customer','select to_jsonb(public.marketing_customer(''attribute'',''5928c530-1548-4253-9f2c-9fb11b66713a''::uuid))','ACCESSO_CLIENTE_RICHIESTO'),
('marketing_directory','select to_jsonb(public.marketing_directory(''''))','LOGIN_RICHIESTO'),
('marketing_merchant','select to_jsonb(public.marketing_merchant(''assets'',''5928c530-1548-4253-9f2c-9fb11b66713a''::uuid,null,null,null))','RISTORANTE_NON_VERIFICATO'),
('marketing_partner','select to_jsonb(public.marketing_partner(''list'',''5928c530-1548-4253-9f2c-9fb11b66713a''::uuid,false,null))','RISTORANTE_NON_VERIFICATO'),
('marketing_rewards','select to_jsonb(public.marketing_rewards(''list'',''5928c530-1548-4253-9f2c-9fb11b66713a''::uuid,null))','RISTORANTE_NON_VERIFICATO'),
('marketing_rewards_operator','select to_jsonb(public.marketing_rewards_operator(''list'',''{}''::jsonb))','STUDIO_ACCESS_DENIED'),
('my_booking_reputation_accesses','select to_jsonb(public.my_booking_reputation_accesses())','EMPTY'),
('my_dinerpass_artwork','select to_jsonb(public.my_dinerpass_artwork(''original'',''00000000-0000-4000-8000-000000000001''::uuid))','NULL'),
('my_dinerpass_collection','select to_jsonb(public.my_dinerpass_collection())','ACCESSO_CLIENTE_RICHIESTO'),
('my_privacy_choices','select to_jsonb(public.my_privacy_choices())','PRIVACY_EMPTY'),
('my_reputation_accesses','select to_jsonb(public.my_reputation_accesses())','EMPTY'),
('my_review_eligibility','select to_jsonb(public.my_review_eligibility())','ACCESSO_CLIENTE_RICHIESTO'),
('my_review_reward_progress','select to_jsonb(public.my_review_reward_progress())','NULL'),
('publish_guest_review','select to_jsonb(public.publish_guest_review(''00000000-0000-4000-8000-000000000001''::uuid,9,''Recensione sintetica''))','RECENSIONE_NON_VALIDA'),
('read_booking_reputation','select to_jsonb(public.read_booking_reputation(''00000000-0000-4000-8000-000000000001''::uuid))','BOOKING_PROFILE_FORBIDDEN'),
('read_shared_dinerpass_reviews','select to_jsonb(public.read_shared_dinerpass_reviews(''00000000-0000-4000-8000-000000000001''::uuid))','ACCESSO_NON_AUTORIZZATO'),
('record_review_adult_check','select to_jsonb(public.record_review_adult_check(''00000000-0000-4000-8000-000000000001''::uuid,true,''operator_in_person''))','OPERATORE_NON_AUTORIZZATO'),
('revoke_dinerpass_sharing','select to_jsonb(public.revoke_dinerpass_sharing())','ACCESSO_CLIENTE_RICHIESTO'),
('select_my_dinerpass','select to_jsonb(public.select_my_dinerpass(''original''))','ACCESSO_CLIENTE_RICHIESTO'),
('set_booking_reputation_choice','select to_jsonb(public.set_booking_reputation_choice(''00000000-0000-4000-8000-000000000001''::uuid,false,''fixture''))','BOOKING_PROFILE_FORBIDDEN'),
('set_my_review_consent','select to_jsonb(public.set_my_review_consent(false,''review-consent-v1''))','ACCESSO_CLIENTE_RICHIESTO'),
('set_my_sharing_preference','select to_jsonb(public.set_my_sharing_preference(false))','ACCESSO_CLIENTE_RICHIESTO'),
('void_guest_visit','select to_jsonb(public.void_guest_visit(''00000000-0000-4000-8000-000000000001''::uuid,''Motivazione sintetica''))','RICHIESTA_NON_VALIDA')) t(name,statement,expect) loop
  got:=null;message:=null;ok:=false;
  begin
   perform set_config('request.jwt.claim.sub','',true);
   perform set_config('request.jwt.claims','{"role":"authenticated"}',true);
   execute 'set local role authenticated';
   execute r.statement into got;
   execute 'reset role';
   ok:=case r.expect when 'EMPTY' then got='[]'::jsonb when 'NULL' then got is null when 'PRIVACY_EMPTY' then got->'sharing_requested'='false'::jsonb and got->'signup_acknowledged'='false'::jsonb else false end;
   if not ok then message:='unexpected result';end if;
  exception when others then
   execute 'reset role';
   ok:=sqlerrm=r.expect;
   if not ok then message:=sqlerrm;end if;
  end;
  insert into gd_rpc_audit values(r.name,coalesce(ok,false),coalesce(message,'PASS'));
 end loop;
end $test$;
select count(*) as total,count(*) filter(where passed) as passed,coalesce(jsonb_agg(jsonb_build_object('name',name,'detail',detail)) filter(where not passed),'[]'::jsonb) as failures from gd_rpc_audit;
rollback;