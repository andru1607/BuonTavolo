-- Preserve public restaurant reviews and redeemed rewards while removing expired visits.
alter table gd_private.venue_reviews alter column visit_id drop not null;
alter table gd_private.retention_evidence_holds drop constraint retention_evidence_holds_kind_check;
alter table gd_private.retention_evidence_holds add constraint retention_evidence_holds_kind_check check(kind in ('qr_access','booking_access','support','visit','booking'));
CREATE OR REPLACE FUNCTION public.gooddiner_retention_hold(p_kind text, p_key text, p_reason text, p_until timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid();
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if p_until is null or p_until<=now() or p_until>now()+interval '12 months' or char_length(btrim(coalesce(p_reason,''))) not between 10 and 500 then raise exception 'ECCEZIONE_NON_VALIDA';end if;
 perform pg_catalog.pg_advisory_xact_lock(712643924);
 if not (case p_kind when 'qr_access' then exists(select 1 from gd_private.reputation_access_log where visit_id::text=p_key) when 'booking_access' then exists(select 1 from gd_private.booking_reputation_access where id::text=p_key) when 'support' then exists(select 1 from gd_private.support_requests where id::text=p_key) when 'visit' then exists(select 1 from public.visits where id::text=p_key) when 'booking' then exists(select 1 from gd_private.bookings where id::text=p_key) else false end) then raise exception 'RECORD_NON_DISPONIBILE';end if;
 insert into gd_private.retention_evidence_holds(kind,record_key,reason,until_at,operator_id) values(p_kind,p_key,btrim(p_reason),p_until,uid) on conflict(kind,record_key) do update set reason=excluded.reason,until_at=excluded.until_at,operator_id=excluded.operator_id;
 return true;
end $function$
;
CREATE OR REPLACE FUNCTION public.gooddiner_venue_reviews(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); v public.visits%rowtype; venue uuid; item gd_private.venue_reviews%rowtype; rid uuid; rate integer; msg text; stamp timestamptz:=clock_timestamp();
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from public.profiles where id=uid) then raise exception 'LOGIN_RICHIESTO';end if;
 if p_action='mine' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'visit_id',r.visit_id,'restaurant_id',r.restaurant_id,'rating',r.rating,'comment',r.comment,'publish_at',r.publish_at,'status',case when r.removed_at is not null then 'removed' when r.publish_at>now() then 'pending' else 'published' end) order by r.created_at desc) from gd_private.venue_reviews r where r.customer_id=uid),'[]'::jsonb);
 elsif p_action='submit' then
  select * into v from public.visits where id=(p_payload->>'visit_id')::uuid and customer_id=uid and status='confirmed' and checked_in_at>=now()-interval '12 months' for update;
  if not found or exists(select 1 from public.restaurants where owner_id=uid) or not exists(select 1 from public.restaurants where id=v.restaurant_id and verified_at is not null and suspended_at is null and owner_id<>uid) then raise exception 'VISITA_NON_VALIDA';end if;
  rate:=(p_payload->>'rating')::integer;msg:=btrim(coalesce(p_payload->>'comment',''));
  if rate is null or rate not between 1 and 10 or char_length(msg)>1200 then raise exception 'RECENSIONE_NON_VALIDA';end if;
  insert into gd_private.venue_reviews(visit_id,customer_id,restaurant_id,rating,comment,created_at,publish_at) values(v.id,uid,v.restaurant_id,rate,msg,stamp,stamp+interval '24 hours') on conflict(visit_id) do nothing returning id into rid;
  if rid is null then raise exception 'VISITA_GIA_RECENSITA';end if;
  return jsonb_build_object('id',rid,'publish_at',stamp+interval '24 hours','status','pending');
 elsif p_action in ('public','merchant') then
  venue:=(p_payload->>'restaurant_id')::uuid;
  if not exists(select 1 from public.restaurants x where x.id=venue and x.verified_at is not null and x.suspended_at is null and ((p_action='merchant' and x.owner_id=uid) or (p_action='public' and exists(select 1 from gd_private.marketing_public_cards c where c.restaurant_id=x.id and c.published)))) then raise exception 'LOCALE_NON_DISPONIBILE';end if;
  return jsonb_build_object('count',(select count(*) from gd_private.venue_reviews r where r.restaurant_id=venue and r.removed_at is null and r.publish_at<=now()),'average',(select round(avg(r.rating),1) from gd_private.venue_reviews r where r.restaurant_id=venue and r.removed_at is null and r.publish_at<=now()),
   'items',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'rating',r.rating,'comment',r.comment,'date',(r.publish_at at time zone 'Europe/Rome')::date,'reply',r.reply) order by r.publish_at desc) from (select * from gd_private.venue_reviews where restaurant_id=venue and removed_at is null and publish_at<=now() order by publish_at desc,id limit 100) r),'[]'::jsonb));
 elsif p_action in ('reply','report') then
  select * into item from gd_private.venue_reviews where id=(p_payload->>'review_id')::uuid and removed_at is null and publish_at<=now() for update;
  if not found then raise exception 'RECENSIONE_NON_DISPONIBILE';end if;
  if not exists(select 1 from public.restaurants x where x.id=item.restaurant_id and x.verified_at is not null and x.suspended_at is null and (x.owner_id=uid or (p_action='report' and exists(select 1 from gd_private.marketing_public_cards c where c.restaurant_id=x.id and c.published)))) then raise exception 'NON_AUTORIZZATO';end if;
  msg:=btrim(coalesce(p_payload->>'message',''));
  if p_action='reply' then
   if char_length(msg)>1200 then raise exception 'RISPOSTA_NON_VALIDA';end if;
   update gd_private.venue_reviews set reply=nullif(msg,''),reply_at=stamp where id=item.id;
  else
   if char_length(msg) not between 10 and 500 then raise exception 'SEGNALAZIONE_NON_VALIDA';end if;
   if (select count(*) from gd_private.venue_review_reports where reporter_id=uid and created_at>now()-interval '24 hours')>=5 then raise exception 'TROPPE_SEGNALAZIONI';end if;
   insert into gd_private.venue_review_reports(review_id,reporter_id,reason) values(item.id,uid,msg) on conflict(review_id,reporter_id) do nothing;
  end if;
  return jsonb_build_object('ok',true);
 else raise exception 'AZIONE_NON_VALIDA';end if;
end $function$
;
create function gd_private.cleanup_visit_booking_retention(p_apply boolean default false,p_limit integer default 100) returns jsonb language plpgsql security definer set search_path='' as $$
declare cutoff timestamptz:=now()-interval '12 months'; v public.visits%rowtype; b gd_private.bookings%rowtype; vc integer:=0;bc integer:=0;held_v integer;held_b integer;mc integer:=0;wc integer:=0;owc integer:=0;
begin
 if p_apply is null or p_limit is null or p_limit not between 1 and 500 then raise exception 'PARAMETRI_NON_VALIDI';end if;
 if not pg_catalog.pg_try_advisory_xact_lock(712643924) then return jsonb_build_object('busy',true);end if;
 -- Preserve active disputes and evidence; recent access records/holds block deletion.
 for v in select x.* from public.visits x where x.checked_in_at<cutoff
 and not exists(select 1 from public.reviews r where r.visit_id=x.id)
 and not exists(select 1 from gd_private.venue_reviews r where r.visit_id=x.id and (r.publish_at>now() or exists(select 1 from gd_private.venue_review_reports d where d.review_id=r.id and d.resolution is null)))
 and not exists(select 1 from public.vouchers w where w.redeemed_visit_id=x.id and w.status<>'redeemed')
 and not exists(select 1 from public.privacy_requests r where r.requester_id=x.customer_id and r.status in ('received','in_review'))
 and not exists(select 1 from gd_private.retention_evidence_holds h where h.kind in ('visit','qr_access') and h.record_key=x.id::text and h.until_at>now())
 and not exists(select 1 from gd_private.reputation_access_log a where a.visit_id=x.id and a.accessed_at>=cutoff)
 order by x.checked_in_at,x.id limit p_limit for update of x skip locked
 loop
  if p_apply then
   -- Recheck dependent review and pending disputes after acquiring the visit lock.
   if exists(select 1 from public.reviews r where r.visit_id=v.id) or exists(select 1 from gd_private.venue_reviews r join gd_private.venue_review_reports d on d.review_id=r.id where r.visit_id=v.id and d.resolution is null) then continue;end if;
   update gd_private.venue_reviews set visit_id=null where visit_id=v.id;
   update public.vouchers set redeemed_visit_id=null where redeemed_visit_id=v.id and status='redeemed';
   delete from gd_private.visit_audit where visit_id=v.id;
   delete from public.visits where id=v.id;
   delete from gd_private.visit_tokens t where t.id=v.token_id and t.expires_at<now()-interval '7 days' and not exists(select 1 from public.visits x where x.token_id=t.id);
  end if;
  vc:=vc+1;
 end loop;
 for b in select x.* from gd_private.bookings x where greatest(x.starts_at,x.updated_at)<cutoff
 and x.status in ('rejected','cancelled','expired','completed','no_show')
 and not exists(select 1 from public.privacy_requests r where r.requester_id=x.customer_id and r.status in ('received','in_review'))
 and not exists(select 1 from gd_private.retention_evidence_holds h where h.kind='booking' and h.record_key=x.id::text and h.until_at>now())
 and not exists(select 1 from gd_private.booking_reputation_access a where a.booking_id=x.id and (a.accessed_at>=cutoff or exists(select 1 from gd_private.retention_evidence_holds h where h.kind='booking_access' and h.record_key=a.id::text and h.until_at>now())))
 and not exists(select 1 from gd_private.booking_waitlist w where w.booking_id=x.id and (w.status='waiting' or greatest(w.created_at,w.desired_at)>=cutoff))
 and not exists(select 1 from gd_private.online_waitlist w where w.booking_id=x.id and (w.status in ('waiting','offered') or greatest(w.created_at,w.desired_day::timestamptz)>=cutoff))
 order by x.starts_at,x.id limit p_limit for update of x skip locked
 loop
  if p_apply then
   delete from gd_private.booking_changes where booking_id=b.id;
   delete from gd_private.booking_waitlist where booking_id=b.id;
   delete from gd_private.online_waitlist where booking_id=b.id;
   delete from gd_private.bookings where id=b.id;
  end if;
  bc:=bc+1;
 end loop;
 if p_apply then
  delete from gd_private.marketing_requests r where r.id in (select q.id from gd_private.marketing_requests q where q.requested_at<cutoff and not exists(select 1 from public.privacy_requests p where p.requester_id=q.customer_id and p.status in ('received','in_review')) order by q.requested_at limit p_limit);get diagnostics mc=row_count;
  delete from gd_private.booking_waitlist r where r.id in (select q.id from gd_private.booking_waitlist q where q.booking_id is null and q.status in ('converted','cancelled') and greatest(q.created_at,q.desired_at)<cutoff order by q.created_at limit p_limit);get diagnostics wc=row_count;
  delete from gd_private.online_waitlist r where r.id in (select q.id from gd_private.online_waitlist q where q.booking_id is null and q.status in ('booked','cancelled','expired') and greatest(q.created_at,q.desired_day::timestamptz)<cutoff and not exists(select 1 from public.privacy_requests p where p.requester_id=q.customer_id and p.status in ('received','in_review')) order by q.created_at limit p_limit);get diagnostics owc=row_count;
 end if;
 select count(*) into held_v from public.visits where checked_in_at<cutoff;
 select count(*) into held_b from gd_private.bookings where greatest(starts_at,updated_at)<cutoff;
 return jsonb_build_object('applied',p_apply,'visits',vc,'bookings',bc,'marketing_requests',mc,'manual_waitlist',wc,'online_waitlist',owc,'old_visits_remaining',held_v,'old_bookings_remaining',held_b);
end $$;
revoke all on function gd_private.cleanup_visit_booking_retention(boolean,integer) from public,anon,authenticated;
-- Audit counts only, not personal data. Production purge remains gated until backup evidence exists.
create table gd_private.visit_booking_retention_runs(id bigint generated always as identity primary key,ran_at timestamptz not null default now(),result jsonb not null);
alter table gd_private.visit_booking_retention_runs enable row level security;
revoke all on gd_private.visit_booking_retention_runs from public,anon,authenticated;
create table gd_private.visit_booking_retention_release(singleton boolean primary key default true check(singleton),enabled boolean not null default false,backup_verified_at timestamptz,backup_evidence text,check(not enabled or (backup_verified_at is not null and char_length(btrim(backup_evidence))>=10)));
insert into gd_private.visit_booking_retention_release default values;
alter table gd_private.visit_booking_retention_release enable row level security;
revoke all on gd_private.visit_booking_retention_release from public,anon,authenticated;
create function gd_private.run_visit_booking_retention() returns jsonb language plpgsql security definer set search_path='' as $$
declare enabled boolean;result jsonb;
begin
 select r.enabled into enabled from gd_private.visit_booking_retention_release r where singleton;
 result:=gd_private.cleanup_visit_booking_retention(coalesce(enabled,false),100);
 insert into gd_private.visit_booking_retention_runs(result) values(result);
 delete from gd_private.visit_booking_retention_runs where ran_at<now()-interval '90 days';
 return result;
end $$;
revoke all on function gd_private.run_visit_booking_retention() from public,anon,authenticated;
select cron.schedule('gooddiner-visit-booking-retention','25 4 * * *','select gd_private.run_visit_booking_retention();');
