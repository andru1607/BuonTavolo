begin;
do $guard$ begin
if not exists(select 1 from pg_trigger where tgname='gd_qa_block_external_signup' and tgenabled='O') or (select count(*) from auth.users)<>5 or exists(select 1 from auth.users where email is null or email not like '%@gooddiner-qa.invalid' or coalesce(encrypted_password,'')<>'') or exists(select 1 from auth.sessions) then raise exception 'QA_ONLY'; end if;
end $guard$;
create temp table gd_rpc_roles(name text primary key,passed boolean,detail text) on commit drop;
do $test$
declare r record; ok boolean; message text; bid uuid; vid uuid; got jsonb; own jsonb; other jsonb;
begin
 for r in select * from (values ('94a2afca-bcc1-4e6a-ace5-d23f20b22ace','ai moderation','select public.gooddiner_ai_moderation_quota()','OPERATORE_NON_AUTORIZZATO'),
('0a2eb7d7-dc33-46cf-872c-625ee563a31e','campaign list','select public.gooddiner_email_campaigns(''list'',''{}''::jsonb)','OPERATORE_NON_AUTORIZZATO'),
('94a2afca-bcc1-4e6a-ace5-d23f20b22ace','operator venues','select public.gooddiner_operator_restaurants(''list'',''{}''::jsonb)','OPERATORE_NON_AUTORIZZATO'),
('0a2eb7d7-dc33-46cf-872c-625ee563a31e','privacy operator','select public.gooddiner_privacy_operator_queue()','OPERATORE_NON_AUTORIZZATO'),
('94a2afca-bcc1-4e6a-ace5-d23f20b22ace','pilot release','select public.gooddiner_reputation_pilot(''list'',''{}''::jsonb)','OPERATORE_NON_AUTORIZZATO'),
('0a2eb7d7-dc33-46cf-872c-625ee563a31e','retention hold','select public.gooddiner_retention_hold(''booking'',''fixture'',''Motivazione sintetica'',now()+interval ''1 day'')','OPERATORE_NON_AUTORIZZATO'),
('94a2afca-bcc1-4e6a-ace5-d23f20b22ace','moderation list','select public.gooddiner_review_moderation(''list'',''{}''::jsonb)','OPERATORE_NON_AUTORIZZATO'),
('0a2eb7d7-dc33-46cf-872c-625ee563a31e','stop reputation','select public.gooddiner_stop_reputation(''Motivazione sintetica'')','OPERATORE_NON_AUTORIZZATO'),
('94a2afca-bcc1-4e6a-ace5-d23f20b22ace','support operator','select public.gooddiner_support(''operator_list'',''{}''::jsonb)','SUPPORT_OPERATOR_FORBIDDEN'),
('0a2eb7d7-dc33-46cf-872c-625ee563a31e','marketing operator','select public.marketing_rewards_operator(''list'',''{}''::jsonb)','STUDIO_ACCESS_DENIED'),
('0a2eb7d7-dc33-46cf-872c-625ee563a31e','operator adult check','select public.record_review_adult_check(''94a2afca-bcc1-4e6a-ace5-d23f20b22ace'',true,''operator_in_person'')','OPERATORE_NON_AUTORIZZATO'),
('94a2afca-bcc1-4e6a-ace5-d23f20b22ace','no show operator','select public.gooddiner_no_show_feedback(''operator_list'',''{}''::jsonb)','OPERATORE_NON_AUTORIZZATO'),
('2fd43209-685d-4c99-be37-b330cb1ac3d4','foreign license','select public.get_my_merchant_license(''5928c530-1548-4253-9f2c-9fb11b66713a'')','RISTORANTE_NON_AUTORIZZATO'),
('2fd43209-685d-4c99-be37-b330cb1ac3d4','foreign checkin','select public.checkin_guest(''GD1:00000000-0000-4000-8000-000000000001'',''5928c530-1548-4253-9f2c-9fb11b66713a'')','RISTORANTE_NON_VERIFICATO'),
('2fd43209-685d-4c99-be37-b330cb1ac3d4','foreign rules','select public.gooddiner_merchant_rules(''5928c530-1548-4253-9f2c-9fb11b66713a'',true)','RISTORANTE_NON_AUTORIZZATO'),
('2fd43209-685d-4c99-be37-b330cb1ac3d4','foreign venue manage','select public.gooddiner_venue_page(''5928c530-1548-4253-9f2c-9fb11b66713a'',''manage'',''{}''::jsonb)','LOCALE_NON_AUTORIZZATO'),
('2fd43209-685d-4c99-be37-b330cb1ac3d4','foreign venue save','select public.gooddiner_venue_page(''5928c530-1548-4253-9f2c-9fb11b66713a'',''save'',''{}''::jsonb)','LOCALE_NON_AUTORIZZATO'),
('2fd43209-685d-4c99-be37-b330cb1ac3d4','foreign venue reviews','select public.gooddiner_venue_reviews(''merchant'',jsonb_build_object(''restaurant_id'',''5928c530-1548-4253-9f2c-9fb11b66713a''))','LOCALE_NON_DISPONIBILE'),
('2fd43209-685d-4c99-be37-b330cb1ac3d4','foreign marketing','select public.marketing_merchant(''assets'',''5928c530-1548-4253-9f2c-9fb11b66713a'',null,null,null)','RISTORANTE_NON_VERIFICATO'),
('2fd43209-685d-4c99-be37-b330cb1ac3d4','foreign partner','select public.marketing_partner(''list'',''5928c530-1548-4253-9f2c-9fb11b66713a'',false,null)','RISTORANTE_NON_VERIFICATO'),
('2fd43209-685d-4c99-be37-b330cb1ac3d4','foreign reward','select public.marketing_rewards(''list'',''5928c530-1548-4253-9f2c-9fb11b66713a'',null)','RISTORANTE_NON_VERIFICATO'),
('0a2eb7d7-dc33-46cf-872c-625ee563a31e','merchant consent','select public.set_my_review_consent(true,''review-consent-v1'')','ACCESSO_CLIENTE_RICHIESTO'),
('0a2eb7d7-dc33-46cf-872c-625ee563a31e','merchant sharing','select public.set_my_sharing_preference(true)','ACCESSO_CLIENTE_RICHIESTO'),
('0a2eb7d7-dc33-46cf-872c-625ee563a31e','merchant DinerPass','select public.my_dinerpass_collection()','ACCESSO_CLIENTE_RICHIESTO'),
('94a2afca-bcc1-4e6a-ace5-d23f20b22ace','sharing disabled','select public.issue_shared_dinerpass_qr()','CONDIVISIONE_NON_ATTIVA'),
('94a2afca-bcc1-4e6a-ace5-d23f20b22ace','invalid export offset','select public.gooddiner_export_private(''bookings'',-1)','OFFSET_NON_VALIDO'),
('94a2afca-bcc1-4e6a-ace5-d23f20b22ace','invalid consent version','select public.set_my_review_consent(true,''invalid'')','INFORMATIVA_NON_VALIDA'),
('94a2afca-bcc1-4e6a-ace5-d23f20b22ace','unknown export category','select public.gooddiner_export_private(''secrets'',0)','CATEGORIA_NON_VALIDA')) t(actor,name,statement,expect) loop
  message:=null;ok:=false;
  begin
   perform set_config('request.jwt.claim.sub',r.actor,true);
   perform set_config('request.jwt.claims',jsonb_build_object('sub',r.actor,'role','authenticated','aal','aal2')::text,true);
   execute 'set local role authenticated';
   execute r.statement;
   execute 'reset role'; message:='unexpected success';
  exception when others then execute 'reset role';ok:=sqlerrm=r.expect;if not ok then message:=sqlerrm;end if;end;
  insert into gd_rpc_roles values(r.name,ok,coalesce(message,'PASS'));
 end loop;
 select id into strict bid from gd_private.bookings where customer_id='94a2afca-bcc1-4e6a-ace5-d23f20b22ace' and booking_name='QA Browser 21';
 select id into strict vid from public.visits where customer_id='94a2afca-bcc1-4e6a-ace5-d23f20b22ace' and restaurant_id='5928c530-1548-4253-9f2c-9fb11b66713a' and status='confirmed';
 perform set_config('request.jwt.claim.sub','94a2afca-bcc1-4e6a-ace5-d23f20b22ace',true);
 perform set_config('request.jwt.claims','{"sub":"94a2afca-bcc1-4e6a-ace5-d23f20b22ace","role":"authenticated","aal":"aal1"}',true);
 execute 'set local role authenticated';
 own:=public.gooddiner_export_private('bookings',0);
 perform public.set_my_review_consent(true,'review-consent-v1');
 perform public.set_my_review_consent(false,'review-consent-v1');
 got:=public.my_review_eligibility();
 execute 'reset role';
 insert into gd_rpc_roles values('own export',exists(select 1 from jsonb_array_elements(own) x where x->>'id'=bid::text),'own booking present');
 insert into gd_rpc_roles values('consent revocation',got->'review_allowed'='false'::jsonb,'consent disabled');
 perform set_config('request.jwt.claim.sub','2351b8eb-2e2b-4d0c-b5bd-0cf56a7ca8b1',true);
 perform set_config('request.jwt.claims','{"sub":"2351b8eb-2e2b-4d0c-b5bd-0cf56a7ca8b1","role":"authenticated","aal":"aal1"}',true);
 execute 'set local role authenticated';
 other:=public.gooddiner_export_private('bookings',0);
 execute 'reset role';
 insert into gd_rpc_roles values('foreign export',not exists(select 1 from jsonb_array_elements(other) x where x->>'id'=bid::text),'foreign booking absent');
 begin
 execute 'set local role authenticated';
 perform public.set_booking_reputation_choice(bid,false,'fixture');
 execute 'reset role'; insert into gd_rpc_roles values('foreign sharing revocation',false,'unexpected success');
 exception when others then execute 'reset role';insert into gd_rpc_roles values('foreign sharing revocation',sqlerrm='BOOKING_PROFILE_FORBIDDEN',sqlerrm);end;
 begin
 execute 'set local role authenticated';
 perform public.gooddiner_venue_reviews('submit',jsonb_build_object('visit_id',vid,'rating',9,'comment','Sintetico'));
 execute 'reset role';insert into gd_rpc_roles values('foreign review',false,'unexpected success');
 exception when others then execute 'reset role';insert into gd_rpc_roles values('foreign review',sqlerrm='VISITA_NON_VALIDA',sqlerrm);end;
 perform set_config('request.jwt.claim.sub','2fd43209-685d-4c99-be37-b330cb1ac3d4',true);
 perform set_config('request.jwt.claims','{"sub":"2fd43209-685d-4c99-be37-b330cb1ac3d4","role":"authenticated","aal":"aal2"}',true);
 begin execute 'set local role authenticated';
 perform public.void_guest_visit(vid,'Motivo sintetico QA');
 execute 'reset role';insert into gd_rpc_roles values('foreign void',false,'unexpected success');
 exception when others then execute 'reset role';insert into gd_rpc_roles values('foreign void',sqlerrm='NON_AUTORIZZATO',sqlerrm);end;
end $test$;
select count(*) as total,count(*) filter(where passed) as passed,coalesce(jsonb_agg(jsonb_build_object('name',name,'detail',detail)) filter(where not passed),'[]'::jsonb) as failures from gd_rpc_roles;
rollback;