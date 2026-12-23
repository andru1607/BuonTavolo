-- Hosted QA only. All 45 original RPC contracts as a confirmed ordinary customer.
-- Each successful call is rolled back in a subtransaction; outer fixture rolled back too.
begin;
do $guard$
declare u uuid; other uuid; v uuid; visit uuid; booking uuid; own_support uuid; foreign_support uuid;
begin
 if to_regclass('gd_qa.browser_test_lease') is null then raise exception 'QA_ONLY';end if;
 if exists(select 1 from gd_qa.browser_test_lease where claimed_at is not null and closed_at is null and expires_at>now()) then raise exception 'QA_BROWSER_BUSY';end if;
 if exists(select 1 from gd_private.reputation_release where enabled) or exists(select 1 from gd_private.booking_reputation_release where enabled) or exists(select 1 from gd_private.push_devices) or exists(select 1 from gd_private.booking_email_settings where enabled) then raise exception 'QA_NOT_ISOLATED';end if;
 select p.id into u from public.profiles p join auth.users a on a.id=p.id where p.role='customer' and a.email_confirmed_at is not null and a.deleted_at is null and not a.is_anonymous and (a.banned_until is null or a.banned_until<=now()) and not exists(select 1 from public.restaurants where owner_id=p.id) and not exists(select 1 from gd_studio_private.operators where user_id=p.id) and exists(select 1 from public.visits z where z.customer_id<>p.id and z.status='confirmed' and z.checked_in_at>now()-interval '12 months') and exists(select 1 from gd_private.bookings b where b.customer_id<>p.id and b.source='online') limit 1;
 select p.id into other from public.profiles p join auth.users a on a.id=p.id where p.id<>u and p.role='customer' and a.email_confirmed_at is not null and not exists(select 1 from public.restaurants where owner_id=p.id) limit 1;
 select r.id into v from public.restaurants r where r.verified_at is not null and r.suspended_at is null and r.owner_id<>u limit 1;
 select z.id into visit from public.visits z where z.customer_id<>u and z.status='confirmed' and z.checked_in_at>now()-interval '12 months' limit 1;
 select b.id into booking from gd_private.bookings b where b.customer_id<>u and b.source='online' limit 1;
 if u is null or other is null or v is null or visit is null or booking is null then raise exception 'QA_FIXTURE_MISSING';end if;
 insert into gd_private.support_requests(requester_id,category,message) values(u,'technical','QA own support sentinel') returning id into own_support;
 insert into gd_private.support_requests(requester_id,category,message) values(other,'technical','QA foreign support sentinel') returning id into foreign_support;
 perform set_config('qa.rpc_matrix',jsonb_build_object('user',u,'other',other,'venue',v,'visit',visit,'booking',booking,'own_support',own_support,'foreign_support',foreign_support)::text,true);
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated','aal','aal1')::text,true);
end $guard$;
set local role authenticated;
do $test$
declare f jsonb:=current_setting('qa.rpc_matrix')::jsonb; v uuid:=(f->>'venue')::uuid; visit uuid:=(f->>'visit')::uuid; booking uuid:=(f->>'booking')::uuid; other uuid:=(f->>'other')::uuid;
 p record; answer jsonb; err text; code text; n int:=0; denied int:=0; allowed int:=0;
begin
 for p in select * from (values
 ('checkin_guest','public.checkin_guest(''GD1:00000000-0000-0000-0000-000000000000'',$1)','RISTORANTE_NON_VERIFICATO'),
 ('get_my_merchant_license','public.get_my_merchant_license($1)','RISTORANTE_NON_AUTORIZZATO'),
 ('gooddiner_activity_notifications','public.gooddiner_activity_notifications(''list'',''[]''::jsonb)','ok'),
 ('gooddiner_ai_moderation_quota','public.gooddiner_ai_moderation_quota()','OPERATORE_NON_AUTORIZZATO'),
 ('gooddiner_email_campaigns','public.gooddiner_email_campaigns(''preview'',''{}''::jsonb)','OPERATORE_NON_AUTORIZZATO'),
 ('gooddiner_email_preferences','public.gooddiner_email_preferences(null)','ok'),
 ('gooddiner_export_private','public.gooddiner_export_private(''support'',0)','own_support'),
 ('gooddiner_merchant_rules','public.gooddiner_merchant_rules($1,false)','RISTORANTE_NON_AUTORIZZATO'),
 ('gooddiner_no_show_feedback','public.gooddiner_no_show_feedback(''operator_list'',''{}''::jsonb)','OPERATORE_NON_AUTORIZZATO'),
 ('gooddiner_operator_restaurants','public.gooddiner_operator_restaurants(''list'',''{}''::jsonb)','OPERATORE_NON_AUTORIZZATO'),
 ('gooddiner_privacy_operator_queue','public.gooddiner_privacy_operator_queue()','OPERATORE_NON_AUTORIZZATO'),
 ('gooddiner_push_device','public.gooddiner_push_device(''status'',''{}''::jsonb)','ok'),
 ('gooddiner_reputation_pilot','public.gooddiner_reputation_pilot(''list'',''{}''::jsonb)','OPERATORE_NON_AUTORIZZATO'),
 ('gooddiner_retention_hold','public.gooddiner_retention_hold(''visit'',$2::text,''QA synthetic reason'',now()+interval ''1 day'')','OPERATORE_NON_AUTORIZZATO'),
 ('gooddiner_review_moderation','public.gooddiner_review_moderation(''list'',''{}''::jsonb)','OPERATORE_NON_AUTORIZZATO'),
 ('gooddiner_stop_reputation','public.gooddiner_stop_reputation(''QA synthetic reason'')','OPERATORE_NON_AUTORIZZATO'),
 ('gooddiner_support','public.gooddiner_support(''list'',''{}''::jsonb)','own_support'),
 ('gooddiner_venue_page','public.gooddiner_venue_page($1,''manage'',null)','LOCALE_NON_AUTORIZZATO'),
 ('gooddiner_venue_reviews','public.gooddiner_venue_reviews(''submit'',jsonb_build_object(''visit_id'',$2,''rating'',9,''comment'',''QA synthetic''))','VISITA_NON_VALIDA'),
 ('issue_guest_qr','public.issue_guest_qr()','ok'),
 ('issue_shared_dinerpass_qr','public.issue_shared_dinerpass_qr()','CONDIVISIONE_NON_ATTIVA'),
 ('marketing_customer','public.marketing_customer(''info'',$1)','ok'),
 ('marketing_directory','public.marketing_directory('''')','ok'),
 ('marketing_merchant','public.marketing_merchant(''stats'',$1,null,null,null)','RISTORANTE_NON_VERIFICATO'),
 ('marketing_partner','public.marketing_partner(''stats'',$1,null,null)','RISTORANTE_NON_VERIFICATO'),
 ('marketing_rewards','public.marketing_rewards(''stats'',$1,null)','RISTORANTE_NON_VERIFICATO'),
 ('marketing_rewards_operator','public.marketing_rewards_operator(''list'',''{}''::jsonb)','STUDIO_ACCESS_DENIED'),
 ('my_booking_reputation_accesses','public.my_booking_reputation_accesses()','ok'),
 ('my_dinerpass_artwork','public.my_dinerpass_artwork(''qa-invalid'',null)','empty'),
 ('my_dinerpass_collection','public.my_dinerpass_collection()','ok'),
 ('my_privacy_choices','public.my_privacy_choices()','ok'),
 ('my_reputation_accesses','public.my_reputation_accesses()','ok'),
 ('my_review_eligibility','public.my_review_eligibility()','ok'),
 ('my_review_reward_progress','public.my_review_reward_progress()','ok'),
 ('publish_guest_review','public.publish_guest_review($2,8,''QA synthetic review'')','42501'),
 ('publish_guest_review_criteria','public.publish_guest_review_criteria($2,8,9,7,''QA synthetic review'')','RISTORANTE_NON_AUTORIZZATO'),
 ('read_booking_reputation','public.read_booking_reputation($3)','disabled'),
 ('read_shared_dinerpass_reviews','public.read_shared_dinerpass_reviews($2)','disabled'),
 ('record_review_adult_check','public.record_review_adult_check($4,true,''operator_remote'')','OPERATORE_NON_AUTORIZZATO'),
 ('revoke_dinerpass_sharing','public.revoke_dinerpass_sharing()','ok'),
 ('select_my_dinerpass','public.select_my_dinerpass(''qa-invalid'')','DINERPASS_NON_SBLOCCATO'),
 ('set_booking_reputation_choice','public.set_booking_reputation_choice($3,false,null)','BOOKING_PROFILE_FORBIDDEN'),
 ('set_my_review_consent','public.set_my_review_consent(false,null)','ok'),
 ('set_my_sharing_preference','public.set_my_sharing_preference(false)','ok'),
 ('void_guest_visit','public.void_guest_visit($2,''QA synthetic reason'')','NON_AUTORIZZATO')
 ) q(name,call,expect) loop
  answer:=null;err:=null;code:=null;
  begin
   execute 'select coalesce(jsonb_agg(to_jsonb(z)),''[]''::jsonb) from '||p.call||' z' into answer using v,visit,booking,other;
   raise exception 'QA_ROLLBACK_PROBE';
  exception when others then err:=sqlerrm;code:=sqlstate;end;
  if p.expect in ('ok','own_support','empty','disabled') then
   if err is distinct from 'QA_ROLLBACK_PROBE' then raise exception 'QA_RPC_ALLOWED_FAILED %: %',p.name,err;end if;
   if p.expect='own_support' and (not exists(select 1 from jsonb_array_elements(coalesce(answer->0,'[]'::jsonb)) x where x->>'id'=f->>'own_support') or exists(select 1 from jsonb_array_elements(coalesce(answer->0,'[]'::jsonb)) x where x->>'id'=f->>'foreign_support')) then raise exception 'QA_RPC_PRIVATE_ISOLATION %',p.name;end if;
   if p.expect='empty' and answer is distinct from '[null]'::jsonb then raise exception 'QA_RPC_EMPTY %',p.name;end if;
   if p.expect='disabled' and (answer->0->>'available')::boolean is distinct from false then raise exception 'QA_RPC_FEATURE_GATE %',p.name;end if;
   allowed:=allowed+1;
  else
   if (case when p.expect='42501' then code else err end) is distinct from p.expect then raise exception 'QA_RPC_DENIAL_FAILED %: %',p.name,err;end if;
   denied:=denied+1;
  end if;
  n:=n+1;
 end loop;
 if n<>45 then raise exception 'QA_RPC_COVERAGE';end if;
 perform set_config('qa.rpc_matrix_result',jsonb_build_object('total',n,'expected_denials',denied,'expected_allowed',allowed)::text,true);
end $test$;
select current_setting('qa.rpc_matrix_result')::jsonb as outcomes;
rollback;
