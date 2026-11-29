do $qa$
declare u uuid:=gen_random_uuid();m uuid:=gen_random_uuid();other_u uuid:=gen_random_uuid();v uuid;b uuid;st timestamptz;j jsonb;
begin begin
insert into auth.users(id,aud,role,email,raw_user_meta_data,email_confirmed_at,is_anonymous,created_at,updated_at) select i,'authenticated','authenticated','qa-nav-'||i||'@example.invalid',jsonb_build_object('nickname','QA booking nav'),now(),false,now(),now() from unnest(array[u,m,other_u]) i;
insert into public.restaurants(owner_id,name,city,verified_at) values(m,'QA booking nav','Garda',now()) returning id into v;
insert into gd_private.booking_settings(restaurant_id) values(v) on conflict do nothing;
update gd_private.booking_settings set enabled=true,online_paused=false,capacity=20,max_party=20,duration_minutes=60,service_windows=(select jsonb_agg(jsonb_build_object('day',d,'from','11:00','to','15:00')) from generate_series(1,7) d) where restaurant_id=v;
st:=((current_date+2)+time '12:00') at time zone 'Europe/Rome';
insert into gd_private.bookings(restaurant_id,customer_id,booking_name,starts_at,party) values(v,u,'QA nav',st,2) returning id into b;
perform set_config('request.jwt.claim.sub',u::text,true);execute 'set local role authenticated';
j:=public.gooddiner_bookings('list',jsonb_build_object('mode','customer','booking_id',b));if jsonb_array_length(j)<>1 or j->0->>'id'<>b::text then raise exception 'FAIL own booking';end if;
j:=public.gooddiner_booking_schedule('notices','{}');if not exists(select 1 from jsonb_array_elements(j->'items') x where x->>'booking_id'=b::text) then raise exception 'FAIL notice link';end if;
execute 'reset role';perform set_config('request.jwt.claim.sub',other_u::text,true);execute 'set local role authenticated';
j:=public.gooddiner_bookings('list',jsonb_build_object('mode','customer','booking_id',b));if jsonb_array_length(j)<>0 then raise exception 'FAIL foreign booking';end if;
j:=public.gooddiner_booking_schedule('notices','{}');if exists(select 1 from jsonb_array_elements(j->'items') x where x->>'booking_id'=b::text) then raise exception 'FAIL foreign notice';end if;
execute 'reset role';perform set_config('request.jwt.claim.sub',m::text,true);execute 'set local role authenticated';
j:=public.gooddiner_bookings('list',jsonb_build_object('mode','merchant','restaurant_id',v,'booking_id',b));if jsonb_array_length(j)<>1 then raise exception 'FAIL merchant lookup';end if;
execute 'reset role';raise exception 'ROLLBACK_NAV_QA';exception when others then if sqlerrm<>'ROLLBACK_NAV_QA' then raise;end if;end;
end $qa$;
