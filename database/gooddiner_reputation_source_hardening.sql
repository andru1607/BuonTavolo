CREATE OR REPLACE FUNCTION public.read_shared_dinerpass_reviews(p_visit_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); v public.visits%rowtype; cutoff timestamptz; version text; customer uuid; items jsonb; n integer;
begin
 if uid is null or not gd_private.current_user_email_confirmed() then raise exception 'ACCESSO_NON_AUTORIZZATO'; end if;
 select approved_at,approved_notice_version into cutoff,version from gd_private.reputation_release where singleton and enabled and approved_at<=now();
 if cutoff is null then return jsonb_build_object('available',false); end if;
 -- Caller must own the venue, have scanned the customer, have a current license,
 -- and hold a fresh, confirmed visit from an explicitly shared QR. No customer-ID lookup.
 select * into v from public.visits where id=p_visit_id and scanned_by=uid
 and status='confirmed' and checked_in_at>now()-interval '5 minutes';
 if not found or v.customer_id=uid then raise exception 'ACCESSO_NON_AUTORIZZATO'; end if;
 perform gd_private.assert_merchant_access(v.restaurant_id,uid);
 perform gd_private.assert_reputation_rules(v.restaurant_id,uid);
 customer:=v.customer_id;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(customer::text,9412));
 select * into v from public.visits where id=p_visit_id and scanned_by=uid and customer_id=customer and status='confirmed' and checked_in_at>now()-interval '5 minutes' for update;
 if not found then raise exception 'ACCESSO_NON_AUTORIZZATO';end if;
 perform gd_private.assert_merchant_access(v.restaurant_id,uid);
 perform gd_private.assert_reputation_rules(v.restaurant_id,uid);
 select approved_at,approved_notice_version into cutoff,version from gd_private.reputation_release where singleton and enabled and approved_at<=now() for share;
 if cutoff is null or version is null or not gd_private.review_eligible(customer) then return jsonb_build_object('available',false);end if;
 if not exists(select 1 from gd_private.reputation_token_choices c
 join gd_private.visit_tokens t on t.id=c.token_id
 where c.token_id=v.token_id and c.chosen_at>=cutoff and c.notice_version=version and c.chosen_at<=v.checked_in_at and c.revoked_at is null
 and t.customer_id=v.customer_id and t.consumed_by=v.restaurant_id
 and t.consumed_at is not null and t.consumed_at<=t.expires_at)
 then return jsonb_build_object('available',false); end if;
 if exists(select 1 from gd_private.reputation_access_log a where a.visit_id=v.id) then raise exception 'CONSULTAZIONE_GIA_ESEGUITA'; end if;
 if (select count(*) from gd_private.reputation_access_log a where a.actor_id=uid and a.accessed_at>now()-interval '1 minute')>=10 then raise exception 'TROPPE_CONSULTAZIONI'; end if;
 -- Only newly collected reviews from an explicitly share-enabled source visit.
 -- No legacy private reviews, free text, identifiers, pending/accepted disputes,
 -- aggregate person score, other visit details, or ratings older than 12 months.
 select coalesce(jsonb_agg(jsonb_build_object('restaurant',q.name,'rating',q.rating,'date',q.day) order by q.created_at desc),'[]'::jsonb)
 into items from (
 select r.name,rv.rating,(rv.published_at at time zone 'Europe/Rome')::date as day,rv.created_at
 from public.reviews rv join public.visits source on source.id=rv.visit_id and source.status='confirmed' and source.customer_id=rv.customer_id and source.restaurant_id=rv.restaurant_id and source.scanned_by=rv.rater_id
 join gd_private.reputation_token_choices c on c.token_id=source.token_id
 join gd_private.visit_tokens t on t.id=c.token_id and t.customer_id=source.customer_id and t.consumed_by=source.restaurant_id and t.consumed_at is not null and t.consumed_at<=t.expires_at
 join public.restaurants r on r.id=rv.restaurant_id
 where rv.customer_id=v.customer_id and rv.status='published' and rv.published_at<=now() and gd_private.review_eligible(rv.customer_id)
 and rv.published_at>=greatest(cutoff,now()-interval '12 months') and c.chosen_at>=cutoff and c.notice_version=version and c.chosen_at<=source.checked_in_at and c.revoked_at is null
 and r.verified_at is not null and r.suspended_at is null
 and not exists(select 1 from public.disputes d where d.review_id=rv.id and d.status in ('pending','accepted'))
 order by rv.created_at desc,rv.id limit 30
 ) q;
 n:=jsonb_array_length(items);
 insert into gd_private.reputation_access_log(visit_id,customer_id,restaurant_id,actor_id,review_count)
 values(v.id,v.customer_id,v.restaurant_id,uid,n);
 return jsonb_build_object('available',true,'reviews',items);
end $function$
;
CREATE OR REPLACE FUNCTION public.issue_shared_dinerpass_qr()
 RETURNS TABLE(qr_token text, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare issued record; uid uuid:=auth.uid(); version text;
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_private.reputation_release g where g.singleton and g.enabled and g.approved_at<=now()) then
  raise exception 'CONDIVISIONE_NON_ATTIVA';
 end if;
 if exists(select 1 from public.restaurants r where r.owner_id=uid) then raise exception 'ACCESSO_CLIENTE_RICHIESTO'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,9412));
 select approved_notice_version into version from gd_private.reputation_release where singleton and enabled and approved_at<=now() for share;
 if version is null or not gd_private.review_eligible(uid) then raise exception 'CONDIVISIONE_NON_AUTORIZZATA';end if;
 select * into issued from public.issue_guest_qr();
 insert into gd_private.reputation_token_choices(token_id,notice_version) values(substring(issued.qr_token from 5)::uuid,version);
 return query select issued.qr_token,issued.expires_at;
end $function$
;
CREATE OR REPLACE FUNCTION public.read_booking_reputation(p_booking_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); b gd_private.bookings%rowtype; g gd_private.booking_reputation_release%rowtype; items jsonb;
begin
 if uid is null or not gd_private.current_user_email_confirmed() then raise exception 'BOOKING_PROFILE_FORBIDDEN'; end if;
 select * into g from gd_private.booking_reputation_release where singleton and enabled and approved_at<=now();
 if not found then return jsonb_build_object('available',false,'reason','disabled'); end if;
 select x.* into b from gd_private.bookings x join public.restaurants r on r.id=x.restaurant_id
 where x.id=p_booking_id and r.owner_id=uid and x.source='online' and x.customer_id<>uid;
 if not found then raise exception 'BOOKING_PROFILE_FORBIDDEN'; end if;
 perform gd_private.assert_merchant_access(b.restaurant_id,uid);
 perform gd_private.assert_reputation_rules(b.restaurant_id,uid);
 -- Serialize with customer withdrawal and other reads. Re-check after taking lock.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(b.customer_id::text,9412));
 select * into b from gd_private.bookings where id=p_booking_id and source='online' and status='confirmed' and starts_at>now() for update;
 if not found or b.customer_id=uid then raise exception 'BOOKING_PROFILE_FORBIDDEN'; end if;
 perform gd_private.assert_merchant_access(b.restaurant_id,uid);
 perform gd_private.assert_reputation_rules(b.restaurant_id,uid);
 select * into g from gd_private.booking_reputation_release where singleton and enabled and approved_at<=now() for share;
 if not found then return jsonb_build_object('available',false,'reason','disabled'); end if;
 if not gd_private.review_eligible(b.customer_id) then return jsonb_build_object('available',false,'reason','not_authorized');end if;
 if not exists(select 1 from gd_private.booking_reputation_grants a where a.booking_id=b.id and a.customer_id=b.customer_id and a.revoked_at is null and a.notice_version=g.notice_version and a.granted_at>=g.approved_at) then
  return jsonb_build_object('available',false,'reason','not_authorized');
 end if;
 -- Customer preference withdrawal (including the existing general privacy control) overrides grants.
 if exists(select 1 from gd_private.privacy_choice_events e where e.user_id=b.customer_id and e.event_kind='withdrawal' and e.recorded_at >= (select granted_at from gd_private.booking_reputation_grants where booking_id=b.id)) then
  return jsonb_build_object('available',false,'reason','not_authorized');
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,9413));
 if (select count(*) from gd_private.booking_reputation_access a where a.actor_id=uid and a.accessed_at>now()-interval '1 minute')>=10 then raise exception 'BOOKING_PROFILE_RATE_LIMIT'; end if;
 -- Reuse the explicit source-visit sharing evidence; no legacy private reviews,
 -- no free text, identifiers, aggregate score or pending/accepted disputes.
 select coalesce(jsonb_agg(jsonb_build_object('restaurant',q.name,'rating',q.rating,'date',q.day) order by q.created_at desc),'[]'::jsonb) into items
 from (select r.name,rv.rating,(rv.published_at at time zone 'Europe/Rome')::date as day,rv.created_at
 from public.reviews rv join public.visits v on v.id=rv.visit_id and v.status='confirmed' and v.customer_id=rv.customer_id and v.restaurant_id=rv.restaurant_id
 join gd_private.reputation_token_choices c on c.token_id=v.token_id and c.revoked_at is null
 join gd_private.visit_tokens t on t.id=c.token_id and t.customer_id=v.customer_id and t.consumed_by=v.restaurant_id and t.consumed_at is not null and t.consumed_at<=t.expires_at
 join gd_private.reputation_release qr on qr.singleton and qr.enabled and qr.approved_at<=now() and qr.approved_notice_version=c.notice_version and c.chosen_at>=qr.approved_at
 join public.restaurants r on r.id=rv.restaurant_id
 where rv.customer_id=b.customer_id and rv.status='published' and rv.published_at<=now() and gd_private.review_eligible(rv.customer_id)
 and rv.rater_id=v.scanned_by and r.verified_at is not null and r.suspended_at is null
 and rv.published_at>=greatest(g.approved_at,now()-interval '12 months') and c.chosen_at>=g.approved_at
 and c.chosen_at<=v.checked_in_at
 and not exists(select 1 from public.disputes d where d.review_id=rv.id and d.status in ('pending','accepted'))
 order by rv.created_at desc,rv.id limit 30) q;
 insert into gd_private.booking_reputation_access(booking_id,customer_id,restaurant_id,actor_id,review_count)
 values(b.id,b.customer_id,b.restaurant_id,uid,jsonb_array_length(items));
 return jsonb_build_object('available',true,'reviews',items);
end $function$
;
CREATE OR REPLACE FUNCTION public.set_booking_reputation_choice(p_booking_id uuid, p_allow boolean, p_notice_version text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); b gd_private.bookings%rowtype; g gd_private.booking_reputation_release%rowtype;
begin
 if uid is null or p_allow is null or not gd_private.current_user_email_confirmed() then raise exception 'BOOKING_PROFILE_FORBIDDEN'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,9412));
 select * into b from gd_private.bookings where id=p_booking_id and customer_id=uid and source='online' for update;
 if not found then raise exception 'BOOKING_PROFILE_FORBIDDEN'; end if;
 if not p_allow then
  update gd_private.booking_reputation_grants set revoked_at=clock_timestamp() where booking_id=b.id and customer_id=uid and revoked_at is null;
  return jsonb_build_object('allowed',false);
 end if;
 select * into g from gd_private.booking_reputation_release where singleton and enabled and approved_at<=now() for share;
 if not found or p_notice_version is distinct from g.notice_version then raise exception 'BOOKING_PROFILE_DISABLED'; end if;
 if b.status<>'confirmed' or b.starts_at<=now() then raise exception 'BOOKING_PROFILE_FORBIDDEN'; end if;
 if exists(select 1 from public.restaurants where owner_id=uid) then raise exception 'BOOKING_PROFILE_FORBIDDEN'; end if;
 insert into gd_private.booking_reputation_grants(booking_id,customer_id,notice_version,granted_at,revoked_at)
 values(b.id,uid,g.notice_version,clock_timestamp(),null)
 on conflict(booking_id) do update set notice_version=excluded.notice_version,granted_at=excluded.granted_at,revoked_at=null;
 return jsonb_build_object('allowed',true);
end $function$
;
