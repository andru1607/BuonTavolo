-- Operator oversight and merchant acceptance. No sharing release flags changed.
create table gd_private.merchant_reputation_rules(restaurant_id uuid not null references public.restaurants(id) on delete cascade,version text not null,accepted_by uuid not null references auth.users(id),accepted_at timestamptz not null default clock_timestamp(),primary key(restaurant_id,version));
alter table gd_private.merchant_reputation_rules enable row level security;
revoke all on gd_private.merchant_reputation_rules from public,anon,authenticated;
create table gd_private.restaurant_suspension_audit(id uuid primary key default gen_random_uuid(),restaurant_id uuid not null references public.restaurants(id),operator_id uuid not null references auth.users(id),suspended boolean not null,reason text not null check(char_length(btrim(reason)) between 10 and 500),recorded_at timestamptz not null default clock_timestamp());
alter table gd_private.restaurant_suspension_audit enable row level security;
revoke all on gd_private.restaurant_suspension_audit from public,anon,authenticated;
create function gd_private.assert_reputation_rules(p_restaurant uuid,p_actor uuid) returns void language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from gd_private.merchant_reputation_rules a where a.restaurant_id=p_restaurant and a.accepted_by=p_actor and a.version='merchant-reputation-rules-v1') then raise exception 'REGOLE_REPUTAZIONE_DA_ACCETTARE';end if;
end $$;
revoke all on function gd_private.assert_reputation_rules(uuid,uuid) from public,anon,authenticated;
create function public.gooddiner_merchant_rules(p_restaurant uuid,p_accept boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from public.restaurants where id=p_restaurant and owner_id=uid and verified_at is not null and suspended_at is null) then raise exception 'RISTORANTE_NON_AUTORIZZATO';end if;
 if p_accept then insert into gd_private.merchant_reputation_rules(restaurant_id,version,accepted_by) values(p_restaurant,'merchant-reputation-rules-v1',uid) on conflict(restaurant_id,version) do update set accepted_by=excluded.accepted_by,accepted_at=clock_timestamp() where gd_private.merchant_reputation_rules.accepted_by<>uid;end if;
 return jsonb_build_object('accepted',exists(select 1 from gd_private.merchant_reputation_rules where restaurant_id=p_restaurant and accepted_by=uid and version='merchant-reputation-rules-v1'),'version','merchant-reputation-rules-v1');
end $$;
revoke all on function public.gooddiner_merchant_rules(uuid,boolean) from public,anon,authenticated;
grant execute on function public.gooddiner_merchant_rules(uuid,boolean) to authenticated;
create function public.gooddiner_operator_restaurants(p_action text,p_payload jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); target uuid; decision boolean; reason text; v public.restaurants%rowtype;
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if p_action='list' then return coalesce((select jsonb_agg(to_jsonb(q)) from (select id,name,city,suspended_at from public.restaurants where verified_at is not null and (coalesce(p_payload->>'query','')='' or position(lower(left(p_payload->>'query',100)) in lower(name||' '||city))>0) order by name,id limit 100) q),'[]'::jsonb);end if;
 if p_action<>'set' or jsonb_typeof(p_payload->'suspended') is distinct from 'boolean' then raise exception 'DECISIONE_NON_VALIDA';end if;
 target:=(p_payload->>'id')::uuid;decision:=(p_payload->>'suspended')::boolean;reason:=btrim(coalesce(p_payload->>'reason',''));
 if char_length(reason) not between 10 and 500 then raise exception 'MOTIVAZIONE_RICHIESTA';end if;
 select * into v from public.restaurants where id=target and verified_at is not null for update;
 if not found then raise exception 'LOCALE_NON_DISPONIBILE';end if;
 if decision=(v.suspended_at is not null) then return jsonb_build_object('ok',true,'changed',false);end if;
 update public.restaurants set suspended_at=case when decision then clock_timestamp() else null end where id=target;
 if decision then update gd_private.booking_settings set online_paused=true,updated_at=now() where restaurant_id=target;end if;
 insert into gd_private.restaurant_suspension_audit(restaurant_id,operator_id,suspended,reason) values(target,uid,decision,reason);
 return jsonb_build_object('ok',true,'changed',true);
end $$;
revoke all on function public.gooddiner_operator_restaurants(text,jsonb) from public,anon,authenticated;
grant execute on function public.gooddiner_operator_restaurants(text,jsonb) to authenticated;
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
 select * into b from gd_private.bookings where id=p_booking_id and source='online' and status in ('pending','confirmed') and starts_at>now() for update;
 if not found or b.customer_id=uid then raise exception 'BOOKING_PROFILE_FORBIDDEN'; end if;
 perform gd_private.assert_merchant_access(b.restaurant_id,uid);
 perform gd_private.assert_reputation_rules(b.restaurant_id,uid);
 select * into g from gd_private.booking_reputation_release where singleton and enabled and approved_at<=now() for share;
 if not found then return jsonb_build_object('available',false,'reason','disabled'); end if;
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

CREATE OR REPLACE FUNCTION public.read_shared_dinerpass_reviews(p_visit_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); v public.visits%rowtype; cutoff timestamptz; items jsonb; n integer;
begin
 if uid is null then raise exception 'ACCESSO_NON_AUTORIZZATO'; end if;
 select approved_at into cutoff from gd_private.reputation_release where singleton and enabled and approved_at<=now();
 if cutoff is null then return jsonb_build_object('available',false); end if;
 -- Caller must own the venue, have scanned the customer, have a current license,
 -- and hold a fresh, confirmed visit from an explicitly shared QR. No customer-ID lookup.
 select * into v from public.visits where id=p_visit_id and scanned_by=uid
 and status='confirmed' and checked_in_at>now()-interval '5 minutes' for update;
 if not found or v.customer_id=uid then raise exception 'ACCESSO_NON_AUTORIZZATO'; end if;
 perform gd_private.assert_merchant_access(v.restaurant_id,uid);
 perform gd_private.assert_reputation_rules(v.restaurant_id,uid);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v.customer_id::text,9412));
 if not exists(select 1 from gd_private.reputation_token_choices c
 join gd_private.visit_tokens t on t.id=c.token_id
 where c.token_id=v.token_id and c.chosen_at>=cutoff and c.revoked_at is null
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
 from public.reviews rv join public.visits source on source.id=rv.visit_id and source.status='confirmed'
 join gd_private.reputation_token_choices c on c.token_id=source.token_id
 join public.restaurants r on r.id=rv.restaurant_id
 where rv.customer_id=v.customer_id and rv.status='published' and rv.published_at<=now() and gd_private.review_eligible(rv.customer_id)
 and rv.published_at>=greatest(cutoff,now()-interval '12 months') and c.chosen_at>=cutoff and c.revoked_at is null
 and not exists(select 1 from public.disputes d where d.review_id=rv.id and d.status in ('pending','accepted'))
 order by rv.created_at desc,rv.id limit 30
 ) q;
 n:=jsonb_array_length(items);
 insert into gd_private.reputation_access_log(visit_id,customer_id,restaurant_id,actor_id,review_count)
 values(v.id,v.customer_id,v.restaurant_id,uid,n);
 return jsonb_build_object('available',true,'reviews',items);
end $function$
;
