do $qa$
declare u uuid:=gen_random_uuid();m uuid:=gen_random_uuid();v uuid;b uuid;legacy uuid;future_b uuid;pending_b uuid;st timestamptz;j jsonb;visits_before int;blocked boolean;
begin begin
insert into auth.users(id,aud,role,email,raw_user_meta_data,email_confirmed_at,is_anonymous,created_at,updated_at) select i,'authenticated','authenticated','qa-close-'||i||'@example.invalid',jsonb_build_object('nickname','QA close'),now(),false,now(),now() from unnest(array[u,m]) i;
insert into public.restaurants(owner_id,name,city,verified_at) values(m,'QA auto attendance','Garda',now()) returning id into v;
insert into gd_private.booking_settings(restaurant_id) values(v) on conflict do nothing;
update gd_private.booking_settings set enabled=true,online_paused=false,capacity=100,max_party=30,duration_minutes=60,service_windows=(select jsonb_agg(jsonb_build_object('day',d,'from','11:00','to','15:00')) from generate_series(1,7) d) where restaurant_id=v;
st:=((current_date-2)+time '12:00') at time zone 'Europe/Rome';
insert into gd_private.bookings(restaurant_id,customer_id,booking_name,starts_at,party) values(v,u,'QA close',st,2) returning id into b;
insert into gd_private.bookings(restaurant_id,customer_id,booking_name,starts_at,party,auto_attendance_eligible) values(v,u,'QA legacy',st-interval '1 day',2,false) returning id into legacy;
insert into gd_private.bookings(restaurant_id,customer_id,booking_name,starts_at,party) values(v,u,'QA future',st+interval '5 days',2) returning id into future_b;
insert into gd_private.bookings(restaurant_id,customer_id,booking_name,starts_at,party) values(v,u,'QA pending',st+interval '30 minutes',9) returning id into pending_b;
select count(*) into visits_before from public.visits where customer_id=u;
perform gd_private.close_elapsed_bookings(100);
if not exists(select 1 from gd_private.bookings where id=b and status='completed' and auto_attendance_at is not null) or not exists(select 1 from gd_private.bookings where id=pending_b and status='expired') or (select count(*) from gd_private.bookings where id in (legacy,future_b) and status='confirmed')<>2 then raise exception 'FAIL closure';end if;
if (select count(*) from public.visits where customer_id=u)<>visits_before then raise exception 'FAIL false visit';end if;
perform set_config('request.jwt.claim.sub',m::text,true);
j:=public.gooddiner_manager_insights('report',jsonb_build_object('restaurant_id',v,'from',(st at time zone 'Europe/Rome')::date,'to',(st at time zone 'Europe/Rome')::date));
if (j->>'covers')::int<>2 or (j->>'presumed_covers')::int<>2 then raise exception 'FAIL report %',j;end if;
j:=public.gooddiner_bookings('no_show',jsonb_build_object('id',b,'without_notice',true));if j->>'status'<>'no_show' then raise exception 'FAIL correction';end if;
j:=public.gooddiner_manager_insights('report',jsonb_build_object('restaurant_id',v,'from',(st at time zone 'Europe/Rome')::date,'to',(st at time zone 'Europe/Rome')::date));
if (j->>'covers')::int<>0 or (j->>'presumed_covers')::int<>0 then raise exception 'FAIL corrected report';end if;
raise exception 'ROLLBACK_CLOSE_QA';exception when others then if sqlerrm<>'ROLLBACK_CLOSE_QA' then raise;end if;end;
end $qa$;
