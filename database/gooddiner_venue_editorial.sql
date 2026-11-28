-- Restaurant-owned editorial content. No customer reputation or private account details.
create table gd_private.venue_editorial (
 restaurant_id uuid primary key references public.restaurants(id) on delete cascade,
 description text not null default '' check(char_length(description)<=1500),
 photos jsonb not null default '[]'::jsonb check(jsonb_typeof(photos)='array' and jsonb_array_length(photos)<=3),
 menu_text text not null default '' check(char_length(menu_text)<=12000),
 menu_photo text,
 updated_at timestamptz not null default now()
);
alter table gd_private.venue_editorial enable row level security;
revoke all on gd_private.venue_editorial from public,anon,authenticated;
create function gd_private.valid_venue_jpeg(p text)
returns boolean language sql immutable set search_path='' as $$
 select coalesce(char_length(p) between 40 and 350000 and p ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$',false)
$$;
revoke all on function gd_private.valid_venue_jpeg(text) from public,anon,authenticated;
create function public.gooddiner_venue_page(p_restaurant uuid,p_action text default 'read',p_content jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); v public.restaurants%rowtype; owner_ok boolean; published boolean; d gd_private.venue_editorial%rowtype; ph jsonb; menu_img text;
begin
 if uid is null or p_restaurant is null then raise exception 'LOGIN_RICHIESTO';end if;
 select * into v from public.restaurants where id=p_restaurant and verified_at is not null and suspended_at is null;
 if not found then raise exception 'LOCALE_NON_DISPONIBILE';end if;
 owner_ok:=v.owner_id=uid and gd_private.current_user_email_confirmed();
 select coalesce((select c.published from gd_private.marketing_public_cards c where c.restaurant_id=v.id),false) into published;
 if p_action='save' then
  if not owner_ok then raise exception 'LOCALE_NON_AUTORIZZATO';end if;
  if jsonb_typeof(p_content) is distinct from 'object' or jsonb_typeof(p_content->'photos') is distinct from 'array'
  or jsonb_typeof(p_content->'description') is distinct from 'string' or jsonb_typeof(p_content->'menu_text') is distinct from 'string' then raise exception 'CONTENUTO_NON_VALIDO';end if;
  ph:=p_content->'photos'; menu_img:=p_content->>'menu_photo';
  if jsonb_array_length(ph)>3 or char_length(p_content->>'description')>1500 or char_length(p_content->>'menu_text')>12000 or (menu_img is not null and not gd_private.valid_venue_jpeg(menu_img)) then raise exception 'CONTENUTO_NON_VALIDO';end if;
  if exists(select 1 from jsonb_array_elements(ph) x where jsonb_typeof(x)<>'string' or not gd_private.valid_venue_jpeg(x#>>'{}')) then raise exception 'FOTO_NON_VALIDA';end if;
  insert into gd_private.venue_editorial(restaurant_id,description,photos,menu_text,menu_photo,updated_at)
  values(v.id,btrim(p_content->>'description'),ph,btrim(p_content->>'menu_text'),menu_img,clock_timestamp())
  on conflict(restaurant_id) do update set description=excluded.description,photos=excluded.photos,menu_text=excluded.menu_text,menu_photo=excluded.menu_photo,updated_at=excluded.updated_at;
 elsif p_action='manage' then
  if not owner_ok then raise exception 'LOCALE_NON_AUTORIZZATO';end if;
 elsif p_action='read' then
  if not published then raise exception 'SCHEDA_NON_PUBBLICATA';end if;
 else raise exception 'AZIONE_NON_VALIDA';end if;
 select * into d from gd_private.venue_editorial where restaurant_id=v.id;
 return jsonb_build_object('id',v.id,'name',v.name,'city',v.city,'published',published,'description',coalesce(d.description,''),'photos',coalesce(d.photos,'[]'::jsonb),'menu_text',coalesce(d.menu_text,''),'menu_photo',d.menu_photo,
 'booking_available',exists(select 1 from gd_private.booking_settings s join gd_private.merchant_licenses l on l.restaurant_id=s.restaurant_id where s.restaurant_id=v.id and s.enabled and not s.online_paused and s.capacity>0 and jsonb_array_length(s.service_windows)>0 and l.status in ('trialing','active') and l.active_until>now()));
end $$;
revoke all on function public.gooddiner_venue_page(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.gooddiner_venue_page(uuid,text,jsonb) to authenticated;
