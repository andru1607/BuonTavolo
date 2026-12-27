-- QA ONLY. Minimal synthetic tables; never apply to hosted Supabase.
-- The three trigger definitions below are read-only snapshots of live definitions
-- inspected on 2026-12-21. No production rows or credentials are copied.
create table public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 nickname text not null check(char_length(nickname) between 3 and 30),
 role text not null check(role in ('customer','merchant'))
);
create table public.restaurants (
 id uuid primary key,
 owner_id uuid not null references public.profiles(id),
 verified_at timestamptz,
 suspended_at timestamptz
);
create table gd_private.marketing_signup_sources (
 user_id uuid primary key references auth.users(id) on delete cascade,
 restaurant_id uuid not null references public.restaurants(id),
 channel text not null check(channel in ('flyer','social','merchant'))
);
create table gd_private.privacy_choice_events (
 id bigint generated always as identity primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 notice_version text not null,
 event_kind text not null check(event_kind in ('signup','preference','withdrawal')),
 terms_ack boolean,privacy_ack boolean,sharing_requested boolean not null,
 recorded_at timestamptz not null default clock_timestamp(),
 check(event_kind<>'signup' or (terms_ack is true and privacy_ack is true))
);
alter table public.profiles enable row level security;
alter table public.restaurants enable row level security;
alter table gd_private.marketing_signup_sources enable row level security;
alter table gd_private.privacy_choice_events enable row level security;
revoke all on gd_private.marketing_signup_sources,gd_private.privacy_choice_events from public,anon,authenticated;
CREATE OR REPLACE FUNCTION gd_private.create_member_profile()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  candidate text;
begin
  candidate := btrim(coalesce(new.raw_user_meta_data->>'nickname', ''));
  if char_length(candidate) not between 3 and 30 then
    candidate := 'ospite_' || substr(replace(new.id::text, '-', ''), 1, 10);
  end if;
  -- Never trust new.raw_user_meta_data->>'role'. No merchant self-promotion.
  insert into public.profiles (id, nickname, role)
  values (new.id, candidate, 'customer');
  return new;
end;
$function$;
CREATE TRIGGER gd_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION gd_private.create_member_profile();

CREATE OR REPLACE FUNCTION gd_private.capture_marketing_source()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m jsonb:=new.raw_user_meta_data; rid text; src text;
begin
 if exists(select 1 from gd_private.signup_invites i where i.used_by=new.id and i.purpose='merchant' and i.used_at is not null) then
 rid:=m->>'gd_merchant_referrer';src:='merchant';
 else rid:=m->>'gd_marketing_restaurant';src:=m->>'gd_marketing_channel';if src is null or src not in ('flyer','social') then return new;end if;end if;
 if rid ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' and src in ('flyer','social','merchant') then
 insert into gd_private.marketing_signup_sources(user_id,restaurant_id,channel)
 select new.id,r.id,src from public.restaurants r where r.id=rid::uuid and r.owner_id<>new.id and r.verified_at is not null and r.suspended_at is null on conflict(user_id) do nothing;
 end if;
 return new;
end $function$;
CREATE TRIGGER gd_capture_signup_marketing AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION gd_private.capture_marketing_source();

CREATE OR REPLACE FUNCTION gd_private.capture_signup_privacy_choices()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m jsonb:=new.raw_user_meta_data->'gd_privacy_choices';
begin
 -- Backward-compatible with already cached registration pages and existing accounts.
 -- No record means no acknowledgement or sharing preference is established.
 if jsonb_typeof(m)='object' and m->>'version'='pilot-2026-11-26-v1'
 and m->'terms'='true'::jsonb and m->'privacy'='true'::jsonb
 and jsonb_typeof(m->'sharing')='boolean' then
  insert into gd_private.privacy_choice_events(user_id,notice_version,event_kind,terms_ack,privacy_ack,sharing_requested)
  values(new.id,'pilot-2026-11-26-v1','signup',true,true,m->'sharing'='true'::jsonb);
 end if;
 return new;
end $function$;
CREATE TRIGGER gd_capture_signup_privacy_choices AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION gd_private.capture_signup_privacy_choices();
