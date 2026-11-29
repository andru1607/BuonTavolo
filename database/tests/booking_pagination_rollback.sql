do $qa$
declare u uuid:=gen_random_uuid();m uuid:=gen_random_uuid();o uuid:=gen_random_uuid();v uuid;bid uuid;st timestamptz;j jsonb;k jsonb;last jsonb;expected int;unique_count int;
begin begin
insert into auth.users(id,aud,role,email,raw_user_meta_data,email_confirmed_at,is_anonymous,created_at,updated_at) select i,'authenticated','authenticated','qa-page-'||i||'@example.invalid',jsonb_build_object('nickname','QA pagination'),now(),false,now(),now() from unnest(array[u,m,o]) i;
insert into public.restaurants(owner_id,name,city,verified_at) values(m,'QA pagination','Garda',now()) returning id into v;
insert into gd_private.booking_settings(restaurant_id) values(v) on conflict do nothing;
update gd_private.booking_settings set enabled=true,online_paused=false,capacity=100,max_party=30,duration_minutes=60,service_windows=(select jsonb_agg(jsonb_build_object('day',d,'from','11:00','to','15:00')) from generate_series(1,7) d) where restaurant_id=v;
st:=((current_date+2)+time '12:00') at time zone 'Europe/Rome';
for i in 1..65 loop
 insert into gd_private.bookings(restaurant_id,customer_id,booking_name,starts_at,party) values(v,u,'QA archived '||i,st-make_interval(days=>i),1) returning id into bid;
 update gd_private.bookings set status='cancelled' where id=bid;
end loop;
insert into gd_private.bookings(restaurant_id,customer_id,booking_name,starts_at,party) values(v,u,'QA active',st,2);
insert into gd_private.bookings(restaurant_id,customer_id,booking_name,starts_at,party) values(v,o,'QA foreign',st,2);
perform set_config('request.jwt.claim.sub',u::text,true);execute 'set local role authenticated';
j:=public.gooddiner_bookings('list','{"mode":"customer","scope":"history","page_size":50}');
if jsonb_array_length(j)<>50 or exists(select 1 from jsonb_array_elements(j) x where x->>'status'<>'cancelled') then raise exception 'FAIL history first page';end if;
last:=j->49;
k:=public.gooddiner_bookings('list',jsonb_build_object('mode','customer','scope','history','page_size',50,'before_at',last->>'starts_at','before_id',last->>'id'));
if jsonb_array_length(k)<>15 then raise exception 'FAIL second page: %',jsonb_array_length(k);end if;
select count(distinct x->>'id') into unique_count from jsonb_array_elements(j||k) x;if unique_count<>65 then raise exception 'FAIL duplicate';end if;
j:=public.gooddiner_bookings('list','{"mode":"customer","scope":"active"}');if jsonb_array_length(j)<>1 or j->0->>'booking_name'<>'QA active' then raise exception 'FAIL active isolation';end if;
execute 'reset role';perform set_config('request.jwt.claim.sub',m::text,true);execute 'set local role authenticated';
j:=public.gooddiner_bookings('list',jsonb_build_object('mode','merchant','restaurant_id',v,'day',(st at time zone 'Europe/Rome')::date,'status','confirmed','query','foreign','page_size',51));
if jsonb_array_length(j)<>1 or j->0->>'booking_name'<>'QA foreign' then raise exception 'FAIL merchant server filters';end if;
execute 'reset role';raise exception 'ROLLBACK_PAGINATION_QA';exception when others then if sqlerrm<>'ROLLBACK_PAGINATION_QA' then raise;end if;end;
end $qa$;
