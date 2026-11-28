-- Emergency stop is deliberately one-way in the operator UI. Restart requires the formal release process.
create table gd_private.reputation_stop_audit(id bigint generated always as identity primary key,operator_id uuid not null references auth.users(id),reason text not null check(char_length(btrim(reason)) between 10 and 500),stopped_at timestamptz not null default clock_timestamp(),qr_was_enabled boolean not null,booking_was_enabled boolean not null);
alter table gd_private.reputation_stop_audit enable row level security;
revoke all on gd_private.reputation_stop_audit from public,anon,authenticated;
create function public.gooddiner_stop_reputation(p_reason text) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); reason text:=btrim(coalesce(p_reason,'')); q boolean; b boolean;
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if char_length(reason) not between 10 and 500 then raise exception 'MOTIVAZIONE_RICHIESTA';end if;
 select enabled into q from gd_private.reputation_release where singleton for update;
 select enabled into b from gd_private.booking_reputation_release where singleton for update;
 update gd_private.reputation_release set enabled=false where singleton;
 update gd_private.booking_reputation_release set enabled=false where singleton;
 insert into gd_private.reputation_stop_audit(operator_id,reason,qr_was_enabled,booking_was_enabled) values(uid,reason,q,b);
 return jsonb_build_object('qr_enabled',false,'booking_enabled',false);
end $$;
revoke all on function public.gooddiner_stop_reputation(text) from public,anon,authenticated;
grant execute on function public.gooddiner_stop_reputation(text) to authenticated;
-- Explicit retention exceptions for independently referenced logs and completed support requests.
create table gd_private.retention_evidence_holds(
 kind text not null check(kind in ('qr_access','booking_access','support')),record_key text not null check(char_length(record_key) between 1 and 100),
 reason text not null check(char_length(btrim(reason)) between 10 and 500),until_at timestamptz not null,
 operator_id uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),primary key(kind,record_key));
alter table gd_private.retention_evidence_holds enable row level security;
revoke all on gd_private.retention_evidence_holds from public,anon,authenticated;
create function public.gooddiner_retention_hold(p_kind text,p_key text,p_reason text,p_until timestamptz) returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if p_until is null or p_until<=now() or p_until>now()+interval '12 months' or char_length(btrim(coalesce(p_reason,''))) not between 10 and 500 then raise exception 'ECCEZIONE_NON_VALIDA';end if;
 if not (case p_kind when 'qr_access' then exists(select 1 from gd_private.reputation_access_log where visit_id::text=p_key) when 'booking_access' then exists(select 1 from gd_private.booking_reputation_access where id::text=p_key) when 'support' then exists(select 1 from gd_private.support_requests where id::text=p_key) else false end) then raise exception 'RECORD_NON_DISPONIBILE';end if;
 insert into gd_private.retention_evidence_holds(kind,record_key,reason,until_at,operator_id) values(p_kind,p_key,btrim(p_reason),p_until,uid) on conflict(kind,record_key) do update set reason=excluded.reason,until_at=excluded.until_at,operator_id=excluded.operator_id;
 return true;
end $$;
revoke all on function public.gooddiner_retention_hold(text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.gooddiner_retention_hold(text,text,text,timestamptz) to authenticated;
create function gd_private.cleanup_reputation_retention() returns jsonb language plpgsql security definer set search_path='' as $$
declare a int; b int; c int;
begin
 if not pg_catalog.pg_try_advisory_xact_lock(712643923) then return jsonb_build_object('busy',true);end if;
 delete from gd_private.reputation_access_log l where l.accessed_at<now()-interval '12 months' and not exists(select 1 from gd_private.retention_evidence_holds h where h.kind='qr_access' and h.record_key=l.visit_id::text and h.until_at>now()) and not exists(select 1 from public.privacy_requests p where p.requester_id=l.customer_id and p.status in ('received','in_review'));get diagnostics a=row_count;
 delete from gd_private.booking_reputation_access l where l.accessed_at<now()-interval '12 months' and not exists(select 1 from gd_private.retention_evidence_holds h where h.kind='booking_access' and h.record_key=l.id::text and h.until_at>now()) and not exists(select 1 from public.privacy_requests p where p.requester_id=l.customer_id and p.status in ('received','in_review'));get diagnostics b=row_count;
 delete from gd_private.support_requests s where s.status='resolved' and s.updated_at<now()-interval '12 months' and not exists(select 1 from gd_private.retention_evidence_holds h where h.kind='support' and h.record_key=s.id::text and h.until_at>now()) and not exists(select 1 from public.privacy_requests p where p.requester_id=s.requester_id and p.status in ('received','in_review'));get diagnostics c=row_count;
 delete from gd_private.retention_evidence_holds where until_at<=now();
 return jsonb_build_object('qr_logs',a,'booking_logs',b,'closed_support',c);
end $$;
revoke all on function gd_private.cleanup_reputation_retention() from public,anon,authenticated;
-- Enable scheduling only after the rollback test is successful.
