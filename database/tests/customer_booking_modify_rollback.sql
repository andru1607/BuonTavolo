do $qa$
declare u uuid:=gen_random_uuid();m uuid:=gen_random_uuid();other_u uuid:=gen_random_uuid();v uuid;b uuid;st timestamptz;j jsonb;blocked boolean;
begin begin
insert into auth.users(id,aud,role,email,raw_user_meta_data,email_confirmed_at,is_anonymous,created_at,updated_at) select i,'authenticated','authenticated','qa-edit-'||i||'@example.invalid',jsonb_build_object('nickname','QA edit'),now(),false,now(),now() from unnest(array[u,m,other_u]) i;
insert into public.restaurants(owner_id,name,city,verified_at) values(m,'QA booking edit','Garda',now()) returning id into v;
insert into gd_private.booking_settings(restaurant_id) values(v) on conflict do nothing;
update gd_private.booking_settings set enabled=true,online_paused=false,capacity=12,max_party=12,duration_minutes=60,service_windows=(select jsonb_agg(jsonb_build_object('day',d,'from','11:00','to','15:00')) from generate_series(1,7) d) where restaurant_id=v;
st:=((current_date+2)+time '12:00') at time zone 'Europe/Rome';
insert into gd_private.bookings(restaurant_id,customer_id,booking_name,starts_at,party) values(v,u,'QA edit',st,8) returning id into b;
perform set_config('request.jwt.claim.sub',other_u::text,true);
blocked:=false;begin perform public.gooddiner_bookings('customer_modify',jsonb_build_object('id',b,'starts_at',st,'party',2));exception when others then blocked:=sqlerrm='BOOKING_FORBIDDEN';end;if not blocked then raise exception 'FAIL foreign edit';end if;
perform set_config('request.jwt.claim.sub',u::text,true);
j:=public.gooddiner_bookings('customer_modify_slots',jsonb_build_object('id',b,'day',(st at time zone 'Europe/Rome')::date,'party',9));
if not exists(select 1 from jsonb_array_elements(j) x where (x->>'starts_at')::timestamptz=st) then raise exception 'FAIL self exclusion';end if;
j:=public.gooddiner_bookings('customer_modify',jsonb_build_object('id',b,'starts_at',st+interval '30 min','party',9));if j->>'status'<>'pending' then raise exception 'FAIL over eight';end if;
j:=public.gooddiner_bookings('customer_modify',jsonb_build_object('id',b,'starts_at',st,'party',4));if j->>'status'<>'confirmed' then raise exception 'FAIL under eight';end if;
blocked:=false;begin perform public.gooddiner_bookings('customer_modify',jsonb_build_object('id',b,'starts_at',st+interval '6 hours','party',4));exception when others then blocked:=sqlerrm='BOOKING_SLOT_FULL';end;if not blocked or not exists(select 1 from gd_private.bookings where id=b and starts_at=st and party=4 and status='confirmed') then raise exception 'FAIL atomic invalid move';end if;
if (select count(*) from gd_private.booking_changes where booking_id=b)<>2 or not exists(select 1 from gd_private.booking_notifications where booking_id=b and recipient_id=m and kind='modified') then raise exception 'FAIL audit notification';end if;
update gd_private.booking_settings set online_paused=true where restaurant_id=v;
j:=public.gooddiner_bookings('cancel',jsonb_build_object('id',b));if j->>'status'<>'cancelled' or exists(select 1 from gd_private.bookings where id=b and no_show_feedback_at is not null) then raise exception 'FAIL cancel';end if;
raise exception 'ROLLBACK_EDIT_QA';exception when others then if sqlerrm<>'ROLLBACK_EDIT_QA' then raise;end if;end;
end $qa$;
