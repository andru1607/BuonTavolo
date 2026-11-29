do $qa$
declare u uuid:=gen_random_uuid();m uuid:=gen_random_uuid();op uuid:=gen_random_uuid();n bigint;j jsonb;blocked boolean;
begin begin
insert into auth.users(id,aud,role,email,raw_user_meta_data,email_confirmed_at,is_anonymous,created_at,updated_at) select i,'authenticated','authenticated','qa-email-'||i||'@example.invalid',jsonb_build_object('nickname','QA email'),now(),false,now(),now() from unnest(array[u,m,op]) i;
insert into gd_studio_private.operators(user_id) values(op);
perform set_config('request.jwt.claim.sub',op::text,true);
j:=public.gooddiner_email_campaigns('preview','{"category":"news","audience":"all"}');n:=(j->>'recipients')::bigint;
perform set_config('request.jwt.claim.sub',u::text,true);
j:=public.gooddiner_email_preferences();if (j->>'allowed')::boolean then raise exception 'FAIL default opt-in';end if;
blocked:=false;begin perform public.gooddiner_email_campaigns('list');exception when others then blocked:=sqlerrm='OPERATORE_NON_AUTORIZZATO';end;if not blocked then raise exception 'FAIL unauthorized studio';end if;
perform public.gooddiner_email_preferences(true);perform public.gooddiner_email_preferences(true);
if (select count(*) from gd_private.email_news_events where user_id=u)<>1 then raise exception 'FAIL consent audit';end if;
perform set_config('request.jwt.claim.sub',op::text,true);
j:=public.gooddiner_email_campaigns('save','{"category":"news","audience":"all","subject":"QA test","body":"Synthetic campaign body only"}');
if (j->>'recipients')::bigint<>n+1 or (j->>'transport_ready')::boolean then raise exception 'FAIL audience/gate';end if;
perform set_config('request.jwt.claim.sub',u::text,true);perform public.gooddiner_email_preferences(false);
perform set_config('request.jwt.claim.sub',op::text,true);
j:=public.gooddiner_email_campaigns('preview','{"category":"news","audience":"all"}');if (j->>'recipients')::bigint<>n then raise exception 'FAIL unsubscribe';end if;
raise exception 'ROLLBACK_EMAIL_QA';exception when others then if sqlerrm<>'ROLLBACK_EMAIL_QA' then raise;end if;end;
end $qa$;
