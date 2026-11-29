CREATE OR REPLACE FUNCTION public.gooddiner_email_campaigns(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid();cat text:=p_payload->>'category';target_audience text:=p_payload->>'audience';n bigint;draft uuid;
begin
 if uid is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=uid) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if p_action in ('preview','save') then
  if cat is null or cat not in ('news','service') or target_audience is null or target_audience not in ('all','customers','merchants') then raise exception 'PARAMETRI_NON_VALIDI';end if;
  select count(distinct lower(u.email)) into n from auth.users u join public.profiles p on p.id=u.id
  where u.email_confirmed_at is not null and u.email is not null and not coalesce(u.is_anonymous,false) and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
  and not exists(select 1 from gd_studio_private.operators o where o.user_id=u.id)
  and (cat='service' or exists(select 1 from gd_private.email_news_preferences e where e.user_id=u.id and e.allowed))
  and (target_audience='all' or (target_audience='merchants' and exists(select 1 from public.restaurants r where r.owner_id=u.id and r.verified_at is not null and r.suspended_at is null)) or (target_audience='customers' and p.role='customer' and not exists(select 1 from public.restaurants r where r.owner_id=u.id)));
  if p_action='preview' then return jsonb_build_object('recipients',n,'transport_ready',false);end if;
  insert into gd_private.email_campaign_drafts(created_by,category,audience,subject,body,service_reason) values(uid,cat,target_audience,btrim(p_payload->>'subject'),btrim(p_payload->>'body'),case when cat='service' then btrim(p_payload->>'service_reason') else null end) returning id into draft;
  return jsonb_build_object('id',draft,'recipients',n,'transport_ready',false);
 elsif p_action='delete' then
  delete from gd_private.email_campaign_drafts where id=(p_payload->>'id')::uuid;
 elsif p_action<>'list' then raise exception 'AZIONE_NON_VALIDA';end if;
 return jsonb_build_object('transport_ready',false,'drafts',coalesce((select jsonb_agg(to_jsonb(q)) from (select id,category,audience,subject,body,service_reason,created_at from gd_private.email_campaign_drafts order by created_at desc,id limit 50) q),'[]'::jsonb));
end $function$
;
