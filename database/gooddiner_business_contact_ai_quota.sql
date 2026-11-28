-- Contact for verified-email accounts; public anonymous form remains fail-closed.
alter table gd_private.support_requests drop constraint support_requests_category_check;
alter table gd_private.support_requests add constraint support_requests_category_check check(category in ('account','booking','visit','technical','other','business'));
CREATE OR REPLACE FUNCTION public.gooddiner_support(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); msg text; cat text;
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from public.profiles where id=uid) then raise exception 'SUPPORT_LOGIN_REQUIRED';end if;
 if p_action in ('operator_list','operator_resolve') then
  if not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'SUPPORT_OPERATOR_FORBIDDEN';end if;
  if p_action='operator_resolve' then
   msg:=btrim(coalesce(p_payload->>'reply',''));
   if char_length(msg) not between 10 and 1200 then raise exception 'SUPPORT_INVALID';end if;
   update gd_private.support_requests set status='resolved',reply=msg,updated_at=now(),resolved_by=uid where id=(p_payload->>'id')::uuid and status<>'resolved';
   if not found then raise exception 'SUPPORT_INVALID';end if;
  end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by (q.status='resolved'),q.created_at desc) from (select id,category,message,status,created_at,reply from gd_private.support_requests order by (status='resolved'),created_at desc limit 100) q),'[]'::jsonb);
 end if;
 if p_action='create' then
  msg:=btrim(coalesce(p_payload->>'message',''));cat:=p_payload->>'category';
  if cat is null or cat not in ('account','booking','visit','technical','other','business') or char_length(msg) not between 10 and 1200 then raise exception 'SUPPORT_INVALID';end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,9418));
  if (select count(*) from gd_private.support_requests where requester_id=uid and created_at>now()-interval '24 hours')>=5 then raise exception 'SUPPORT_RATE_LIMIT';end if;
  insert into gd_private.support_requests(requester_id,category,message) values(uid,cat,msg);
 elsif p_action<>'list' or p_action is null then raise exception 'SUPPORT_INVALID';end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc) from (select id,category,message,status,created_at,reply from gd_private.support_requests where requester_id=uid order by created_at desc limit 50) q),'[]'::jsonb);
end $function$
;

-- AI guide quota: global project cap; no case data passed to the provider.
create table gd_private.ai_moderation_daily_quota(day date primary key,calls integer not null check(calls between 1 and 10));
alter table gd_private.ai_moderation_daily_quota enable row level security;
revoke all on gd_private.ai_moderation_daily_quota from public,anon,authenticated;
create function public.gooddiner_ai_moderation_quota() returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=auth.uid()) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 insert into gd_private.ai_moderation_daily_quota(day,calls) values((now() at time zone 'Europe/Rome')::date,1)
 on conflict(day) do update set calls=gd_private.ai_moderation_daily_quota.calls+1 where gd_private.ai_moderation_daily_quota.calls<10;
 return found;
end $$;
revoke all on function public.gooddiner_ai_moderation_quota() from public,anon,authenticated;
grant execute on function public.gooddiner_ai_moderation_quota() to authenticated;
