-- Explicit opt-in for product news, distinct from necessary service communications.
create table gd_private.email_news_preferences(user_id uuid primary key references public.profiles(id) on delete cascade,allowed boolean not null,changed_at timestamptz not null default now(),notice_version text not null);
create table gd_private.email_news_events(id bigint generated always as identity primary key,user_id uuid not null references public.profiles(id) on delete cascade,allowed boolean not null,changed_at timestamptz not null default now(),notice_version text not null);
create table gd_private.email_campaign_drafts(id uuid primary key default gen_random_uuid(),created_by uuid not null references auth.users(id),category text not null check(category in ('news','service')),audience text not null check(audience in ('all','customers','merchants')),subject text not null check(char_length(btrim(subject)) between 3 and 120),body text not null check(char_length(btrim(body)) between 10 and 6000),service_reason text,created_at timestamptz not null default now(),check(category<>'service' or (service_reason is not null and char_length(btrim(service_reason)) between 10 and 500)));
alter table gd_private.email_news_preferences enable row level security;
alter table gd_private.email_news_events enable row level security;
alter table gd_private.email_campaign_drafts enable row level security;
revoke all on gd_private.email_news_preferences,gd_private.email_news_events,gd_private.email_campaign_drafts from public,anon,authenticated;
create function public.gooddiner_email_preferences(p_allow boolean default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();r gd_private.email_news_preferences%rowtype;
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from public.profiles where id=uid) then raise exception 'LOGIN_RICHIESTO';end if;
 perform 1 from public.profiles where id=uid for update;
 select * into r from gd_private.email_news_preferences where user_id=uid;
 if p_allow is not null and (r.user_id is null or r.allowed is distinct from p_allow) then
  insert into gd_private.email_news_preferences(user_id,allowed,notice_version) values(uid,p_allow,'email-news-v1') on conflict(user_id) do update set allowed=excluded.allowed,changed_at=now(),notice_version=excluded.notice_version;
  insert into gd_private.email_news_events(user_id,allowed,notice_version) values(uid,p_allow,'email-news-v1');
  select * into r from gd_private.email_news_preferences where user_id=uid;
 end if;
 return jsonb_build_object('allowed',coalesce(r.allowed,false),'changed_at',r.changed_at,'notice_version',r.notice_version);
end $$;
revoke all on function public.gooddiner_email_preferences(boolean) from public,anon,authenticated;
grant execute on function public.gooddiner_email_preferences(boolean) to authenticated;
create function public.gooddiner_email_campaigns(p_action text,p_payload jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();cat text:=p_payload->>'category';aud text:=p_payload->>'audience';n bigint;draft uuid;
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if p_action in ('preview','save') then
  if cat is null or cat not in ('news','service') or aud is null or aud not in ('all','customers','merchants') then raise exception 'PARAMETRI_NON_VALIDI';end if;
  select count(distinct lower(u.email)) into n from auth.users u join public.profiles p on p.id=u.id
  where u.email_confirmed_at is not null and u.email is not null and not coalesce(u.is_anonymous,false) and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
  and not exists(select 1 from gd_studio_private.operators o where o.user_id=u.id)
  and (cat='service' or exists(select 1 from gd_private.email_news_preferences e where e.user_id=u.id and e.allowed))
  and (aud='all' or (aud='merchants' and exists(select 1 from public.restaurants r where r.owner_id=u.id and r.verified_at is not null and r.suspended_at is null)) or (aud='customers' and p.role='customer' and not exists(select 1 from public.restaurants r where r.owner_id=u.id)));
  if p_action='preview' then return jsonb_build_object('recipients',n,'transport_ready',false);end if;
  insert into gd_private.email_campaign_drafts(created_by,category,audience,subject,body,service_reason) values(uid,cat,aud,btrim(p_payload->>'subject'),btrim(p_payload->>'body'),case when cat='service' then btrim(p_payload->>'service_reason') else null end) returning id into draft;
  return jsonb_build_object('id',draft,'recipients',n,'transport_ready',false);
 elsif p_action='delete' then
  delete from gd_private.email_campaign_drafts where id=(p_payload->>'id')::uuid;
 elsif p_action<>'list' then raise exception 'AZIONE_NON_VALIDA';end if;
 return jsonb_build_object('transport_ready',false,'drafts',coalesce((select jsonb_agg(to_jsonb(q)) from (select id,category,audience,subject,body,service_reason,created_at from gd_private.email_campaign_drafts order by created_at desc,id limit 50) q),'[]'::jsonb));
end $$;
revoke all on function public.gooddiner_email_campaigns(text,jsonb) from public,anon,authenticated;
grant execute on function public.gooddiner_email_campaigns(text,jsonb) to authenticated;
