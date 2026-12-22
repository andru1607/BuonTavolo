-- QA CANDIDATE ONLY. Intentionally cannot be applied to hosted Supabase.
-- No activation, no modifications to legacy vouchers, no live publication trigger.
begin;
do $$begin if not (current_database()='gooddiner_welcome_qa' or (current_database()='signup_qa' and to_regclass('gd_private.welcome_auth_fixture_only') is not null)) or to_regprocedure('gd_private.award_dinerpass_on_review()') is not null then raise exception 'WELCOME_DISPOSABLE_ONLY';end if;end$$;
create table gd_private.welcome_program(singleton boolean primary key check(singleton),enabled boolean not null default false,starts_at timestamptz not null,allocated_slots integer not null default 0 check(allocated_slots between 0 and 500));
insert into gd_private.welcome_program(singleton,enabled,starts_at) values(true,false,clock_timestamp());
create table gd_private.welcome_offers(restaurant_id uuid primary key references public.restaurants(id),owner_id uuid not null references auth.users(id),coffee boolean not null,discount boolean not null,updated_at timestamptz not null);
create table gd_private.welcome_accounts(customer_id uuid primary key references auth.users(id) on delete cascade,qr_source uuid references public.restaurants(id),enrolled_at timestamptz not null,cycle_start timestamptz not null,cycle_no int not null default 1 check(cycle_no>0),welcome_available boolean not null);
create table gd_private.welcome_awards(id uuid primary key default gen_random_uuid(),customer_id uuid not null references gd_private.welcome_accounts(customer_id) on delete cascade,cycle_no int not null,kind text not null check(kind in ('coffee','discount20')),threshold int not null check(threshold in (5,10)),matured_at timestamptz not null,expires_at timestamptz not null,selected_venue uuid references public.restaurants(id),code text unique,redeemed_at timestamptz,redeemed_visit_id uuid unique references public.visits(id),unique(customer_id,cycle_no),check(expires_at=matured_at+interval '60 days'),check((selected_venue is null)=(code is null)),check((redeemed_at is null)=(redeemed_visit_id is null)),check(redeemed_at is null or code is not null));
create table gd_private.welcome_award_visits(award_id uuid references gd_private.welcome_awards(id) on delete cascade,visit_id uuid unique references public.visits(id),primary key(award_id,visit_id));
create table gd_private.welcome_award_venues(award_id uuid references gd_private.welcome_awards(id) on delete cascade,restaurant_id uuid references public.restaurants(id),owner_id uuid not null references auth.users(id),primary key(award_id,restaurant_id));
alter table gd_private.welcome_program enable row level security;
alter table gd_private.welcome_offers enable row level security;
alter table gd_private.welcome_accounts enable row level security;
alter table gd_private.welcome_awards enable row level security;
alter table gd_private.welcome_award_visits enable row level security;
alter table gd_private.welcome_award_venues enable row level security;
revoke all on gd_private.welcome_program,gd_private.welcome_offers,gd_private.welcome_accounts,gd_private.welcome_awards,gd_private.welcome_award_visits,gd_private.welcome_award_venues from public,anon,authenticated,service_role;
create function gd_private.welcome_active() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select p.enabled and f.personal_reviews_enabled and f.rewards_enabled from gd_private.welcome_program p cross join gd_private.business_features f where p.singleton and f.singleton),false)
$$;
create function gd_private.welcome_actor() returns uuid language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();s text:=auth.jwt()->>'session_id';
begin
 if u is null or s is null or s !~ '^[0-9a-fA-F-]{36}$' then raise exception 'WELCOME_DENIED';end if;
 if not exists(select 1 from auth.users a join auth.sessions x on x.user_id=a.id where a.id=u and x.id=s::uuid and a.email_confirmed_at is not null and a.deleted_at is null and not coalesce(a.is_anonymous,false) and (a.banned_until is null or a.banned_until<=now()) and (x.not_after is null or x.not_after>now())) then raise exception 'WELCOME_DENIED';end if;
 return u;
end$$;
create function gd_private.welcome_customer_ok(u uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users a join public.profiles p on p.id=a.id join gd_private.review_eligibility e on e.customer_id=a.id where a.id=u and p.role='customer' and a.email_confirmed_at is not null and a.deleted_at is null and not coalesce(a.is_anonymous,false) and (a.banned_until is null or a.banned_until<=now()) and e.adult_verified_at is not null and e.review_consent_at is not null) and not exists(select 1 from public.restaurants where owner_id=u)
$$;
create function gd_private.welcome_venue_ok(v uuid,o uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.restaurants r join gd_private.merchant_licenses l on l.restaurant_id=r.id where r.id=v and r.owner_id=o and r.verified_at is not null and r.suspended_at is null and l.status in ('trialing','active') and l.active_until>now())
$$;

-- Campaign code is a server-issued public flyer token, not proof of physical attendance.
-- Only a digest is kept. Rotation must be explicit, affects future signups only.
create table gd_private.welcome_qr_campaigns(id uuid primary key default gen_random_uuid(),restaurant_id uuid not null references public.restaurants(id),owner_id uuid not null references auth.users(id),token_digest bytea not null unique check(octet_length(token_digest)=32),issued_at timestamptz not null,revoked_at timestamptz);
create unique index welcome_qr_one_active on gd_private.welcome_qr_campaigns(restaurant_id) where revoked_at is null;
create table gd_private.welcome_qr_signup_proof(user_id uuid primary key references auth.users(id) on delete cascade deferrable initially deferred,campaign_id uuid not null references gd_private.welcome_qr_campaigns(id),restaurant_id uuid not null references public.restaurants(id),captured_at timestamptz not null,slot_number integer unique check(slot_number between 1 and 500),slot_assigned_at timestamptz,check((slot_number is null)=(slot_assigned_at is null)));
alter table gd_private.welcome_qr_campaigns enable row level security;
alter table gd_private.welcome_qr_signup_proof enable row level security;
revoke all on gd_private.welcome_qr_campaigns,gd_private.welcome_qr_signup_proof from public,anon,authenticated,service_role;
create function public.gooddiner_welcome_campaign_qa(p_venue uuid,p_replace boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=gd_private.welcome_actor();t timestamptz:=clock_timestamp();token text;cid uuid;
begin
 if not gd_private.welcome_active() or p_replace is null or not gd_private.welcome_venue_ok(p_venue,u) then raise exception 'WELCOME_DENIED';end if;
 if exists(select 1 from gd_private.welcome_program where singleton and allocated_slots>=500) then raise exception 'WELCOME_QUOTA_FULL';end if;
 perform 1 from public.restaurants r where r.id=p_venue and r.owner_id=u for update;
 if not found or not exists(select 1 from gd_private.welcome_offers o where o.restaurant_id=p_venue and o.owner_id=u and (o.coffee or o.discount)) then raise exception 'WELCOME_DENIED';end if;
 if exists(select 1 from gd_private.welcome_qr_campaigns c where c.restaurant_id=p_venue and c.revoked_at is null) and not p_replace then raise exception 'WELCOME_CAMPAIGN_EXISTS';end if;
 if (select count(*) from gd_private.welcome_qr_campaigns c where c.restaurant_id=p_venue and c.issued_at>t-interval '24 hours')>=5 then raise exception 'WELCOME_CAMPAIGN_LIMIT';end if;
 update gd_private.welcome_qr_campaigns set revoked_at=t where restaurant_id=p_venue and revoked_at is null;
 token:=encode(extensions.gen_random_bytes(32),'hex');
 insert into gd_private.welcome_qr_campaigns(restaurant_id,owner_id,token_digest,issued_at) values(p_venue,u,extensions.digest(token,'sha256'),t) returning id into cid;
 return jsonb_build_object('campaign_id',cid,'restaurant_id',p_venue,'token',token);
end$$;
create function gd_private.welcome_capture_signup_qa() returns trigger language plpgsql security definer set search_path='' as $$
declare m jsonb:=new.raw_user_meta_data;rid text:=m->>'gd_marketing_restaurant';token text:=m->>'gd_welcome_campaign';c gd_private.welcome_qr_campaigns%rowtype;
begin
 -- Do not retain the token in Auth metadata (even for an invalid campaign).
 new.raw_user_meta_data:=coalesce(m,'{}'::jsonb)-'gd_welcome_campaign';
 if not gd_private.welcome_active() or coalesce(new.is_anonymous,false) or (m->>'gd_invite_purpose')='merchant' or new.created_at is null or new.created_at>clock_timestamp()+interval '5 minutes' or not exists(select 1 from gd_private.welcome_program p where p.singleton and new.created_at>=p.starts_at) or (m->>'gd_marketing_channel') is distinct from 'flyer' or rid is null or rid !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' or token is null or token !~ '^[a-f0-9]{64}$' then return new;end if;
 select q.* into c from gd_private.welcome_qr_campaigns q join gd_private.welcome_offers o on o.restaurant_id=q.restaurant_id and o.owner_id=q.owner_id
 where q.restaurant_id=rid::uuid and q.token_digest=extensions.digest(token,'sha256') and q.revoked_at is null and q.owner_id<>new.id and q.issued_at<=new.created_at and (o.coffee or o.discount) and gd_private.welcome_venue_ok(q.restaurant_id,q.owner_id) for share of q,o;
 if found then insert into gd_private.welcome_qr_signup_proof(user_id,campaign_id,restaurant_id,captured_at) values(new.id,c.id,c.restaurant_id,clock_timestamp()) on conflict(user_id) do nothing;end if;
 return new;
end$$;
-- Deferred FK makes capture before insertion possible while stripping token. UPDATE only strips metadata, never grants proof.
create trigger welcome_capture_signup_fixture before insert on auth.users for each row execute function gd_private.welcome_capture_signup_qa();

-- One global, non-recycling promotion quota; allocate only on confirmed signup.
-- Atomic UPDATE serializes concurrent confirmations across all restaurants.
create function gd_private.welcome_allocate_slot_qa() returns trigger language plpgsql security definer set search_path='' as $$
declare assigned integer;
begin
 if new.email_confirmed_at is null or coalesce(new.is_anonymous,false) or new.deleted_at is not null or (new.banned_until is not null and new.banned_until>now()) then return new;end if;
 if tg_op='UPDATE' and old.email_confirmed_at is not null then return new;end if;
 if not gd_private.welcome_active() then return new;end if;
 perform 1 from gd_private.welcome_qr_signup_proof p where p.user_id=new.id and p.slot_number is null for update;
 if not found then return new;end if;
 update gd_private.welcome_program set allocated_slots=allocated_slots+1
 where singleton and enabled and allocated_slots<500 and new.created_at>=starts_at
 returning allocated_slots into assigned;
 if assigned is not null then
  update gd_private.welcome_qr_signup_proof set slot_number=assigned,slot_assigned_at=clock_timestamp() where user_id=new.id;
 end if;
 return new;
end$$;
create trigger welcome_allocate_slot_fixture after insert or update of email_confirmed_at on auth.users for each row execute function gd_private.welcome_allocate_slot_qa();
revoke all on function gd_private.welcome_allocate_slot_qa() from public,anon,authenticated,service_role;


-- GoTrue may write its original metadata again after INSERT. Never recapture on UPDATE.
create function gd_private.welcome_cleanup_metadata_qa() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 new.raw_user_meta_data:=coalesce(new.raw_user_meta_data,'{}'::jsonb)-'gd_welcome_campaign';
 return new;
end$$;
create trigger welcome_cleanup_metadata_fixture before update of raw_user_meta_data on auth.users for each row execute function gd_private.welcome_cleanup_metadata_qa();
revoke all on function gd_private.welcome_cleanup_metadata_qa() from public,anon,authenticated,service_role;

revoke all on function gd_private.welcome_capture_signup_qa(),public.gooddiner_welcome_campaign_qa(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.gooddiner_welcome_campaign_qa(uuid,boolean) to authenticated;


-- Owner-facing marketing receipt. Existing printed material is not rotated by reads.
create function public.gooddiner_welcome_marketing_qa(p_venue uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=gd_private.welcome_actor();o gd_private.welcome_offers%rowtype;c uuid;
begin
 if not gd_private.welcome_active() or not gd_private.welcome_venue_ok(p_venue,u) then raise exception 'WELCOME_DENIED';end if;
 select * into o from gd_private.welcome_offers where restaurant_id=p_venue and owner_id=u;
 select id into c from gd_private.welcome_qr_campaigns where restaurant_id=p_venue and owner_id=u and revoked_at is null;
 return jsonb_build_object('restaurant_id',p_venue,'coffee',coalesce(o.coffee,false),'discount',coalesce(o.discount,false),'campaign_id',c,'slots_remaining',(select 500-allocated_slots from gd_private.welcome_program where singleton));
end$$;
-- A previously saved public flyer link can be revalidated for reprinting.
-- The database retains only the digest, so this never reveals the original token.
create function public.gooddiner_welcome_reprint_qa(p_venue uuid,p_token text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=gd_private.welcome_actor();c uuid;
begin
 if not gd_private.welcome_active() or not gd_private.welcome_venue_ok(p_venue,u) or p_token is null or p_token !~ '^[a-f0-9]{64}$' then raise exception 'WELCOME_DENIED';end if;
 select q.id into c from gd_private.welcome_qr_campaigns q join gd_private.welcome_offers o on o.restaurant_id=q.restaurant_id and o.owner_id=q.owner_id where q.restaurant_id=p_venue and q.owner_id=u and q.revoked_at is null and q.token_digest=extensions.digest(p_token,'sha256') and (o.coffee or o.discount);
 if c is null then raise exception 'WELCOME_UNAVAILABLE';end if;
 if exists(select 1 from gd_private.welcome_program where singleton and allocated_slots>=500) then raise exception 'WELCOME_QUOTA_FULL';end if;
 return jsonb_build_object('restaurant_id',p_venue,'campaign_id',c);
end$$;
revoke all on function public.gooddiner_welcome_marketing_qa(uuid),public.gooddiner_welcome_reprint_qa(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.gooddiner_welcome_marketing_qa(uuid),public.gooddiner_welcome_reprint_qa(uuid,text) to authenticated;

-- Enroll only post-cutover verified customers with no legacy rewards/carry.
-- Proof is captured at Auth insert, never from mutable metadata, a late scan or the URL alone.
create function gd_private.welcome_enroll(u uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare created timestamptz;source uuid;cutoff timestamptz;
begin
 if not gd_private.welcome_active() or not gd_private.welcome_customer_ok(u) then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gooddiner-welcome:'||u::text,0));
 if exists(select 1 from gd_private.welcome_accounts where customer_id=u) then return true;end if;
 select starts_at into cutoff from gd_private.welcome_program where singleton;
 select created_at into created from auth.users where id=u;
 if created is null or created<cutoff or exists(select 1 from public.vouchers where customer_id=u) or exists(select 1 from gd_private.review_reward_carry where customer_id=u and expired_positive>0) then return false;end if;
 select p.restaurant_id into source from gd_private.welcome_qr_signup_proof p where p.user_id=u and p.slot_number is not null;
 insert into gd_private.welcome_accounts(customer_id,qr_source,enrolled_at,cycle_start,welcome_available) values(u,source,clock_timestamp(),created,source is not null);
 return true;
end$$;
create function gd_private.welcome_qualified(u uuid,after_at timestamptz)
returns table(visit_id uuid,venue_id uuid,published_at timestamptz) language sql stable security definer set search_path='' as $$
 select v.id,v.restaurant_id,r.published_at from public.visits v join public.reviews r on r.visit_id=v.id and r.customer_id=v.customer_id and r.restaurant_id=v.restaurant_id
 where v.customer_id=u and v.status='confirmed' and v.checked_in_at>=after_at and v.checked_in_at<=now() and r.status='published' and r.rating between 8 and 10 and r.rater_id<>u and r.published_at>=v.checked_in_at and r.published_at<=now()
 and not exists(select 1 from public.disputes d where d.review_id=r.id and d.status in ('pending','accepted'))
 and not exists(select 1 from gd_private.welcome_award_visits a where a.visit_id=v.id)
 order by r.published_at,v.id
$$;
-- Deterministic first qualifying path, stable ordering; at same event discount takes priority.
-- If an offer is missing, do not manufacture a voucher; retain progress.
create function gd_private.welcome_refresh(u uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare a gd_private.welcome_accounts%rowtype;q record;need int;seen uuid[]:='{}';venues uuid[]:='{}';chosen uuid[];venue_choices uuid[];kind text;aid uuid;t timestamptz;owner uuid;venue uuid;candidate record;
begin
 if not gd_private.welcome_enroll(u) then return null;end if;
 -- welcome_enroll takes a customer transaction lock, also used by claim and redemption.
 select * into a from gd_private.welcome_accounts where customer_id=u for update;
 need:=case when a.welcome_available then 5 else 10 end;
 for q in select * from gd_private.welcome_qualified(u,a.cycle_start) loop
  seen:=array_append(seen,q.visit_id);venues:=array_append(venues,q.venue_id);
  if (select count(*) from unnest(venues) x where x=q.venue_id)>=need and exists(select 1 from gd_private.welcome_offers o where o.restaurant_id=q.venue_id and o.discount and gd_private.welcome_venue_ok(o.restaurant_id,o.owner_id)) then
   kind:='discount20';venue_choices:=array[q.venue_id];
   select array_agg(s.visit_id order by s.ord) into chosen from (select z.visit_id,z.ord from unnest(seen,venues) with ordinality z(visit_id,venue_id,ord) where z.venue_id=q.venue_id order by z.ord limit need) s;
  elsif cardinality(seen)>=need and (select count(distinct x) from unnest(venues) x)>=2 then
   select array_agg(o.restaurant_id order by o.restaurant_id) into venue_choices from gd_private.welcome_offers o where o.coffee and gd_private.welcome_venue_ok(o.restaurant_id,o.owner_id) and exists(select 1 from public.visits v where v.customer_id=u and v.restaurant_id=o.restaurant_id and v.status='confirmed' and v.checked_in_at<=now());
   if cardinality(venue_choices)>0 then
    kind:='coffee';
    -- Use exactly N qualifying visits, ensuring at least two venues even when an offer becomes eligible later.
    chosen:=seen[1:need];
    if (select count(distinct x) from unnest(venues[1:need]) x)=1 then
     for candidate in select z.visit_id,z.venue_id from unnest(seen,venues) z(visit_id,venue_id) where z.venue_id<>venues[1] limit 1 loop chosen:=seen[1:need-1]||candidate.visit_id;end loop;
    end if;
   end if;
  end if;
  exit when kind is not null;
 end loop;
 if kind is null then return null;end if;
 -- Lock eligible offer rows and recheck current ownership/opt-in before commitment.
 perform 1 from gd_private.welcome_offers o where o.restaurant_id=any(venue_choices) order by o.restaurant_id for update;
 select array_agg(o.restaurant_id order by o.restaurant_id) into venue_choices from gd_private.welcome_offers o where o.restaurant_id=any(venue_choices) and gd_private.welcome_venue_ok(o.restaurant_id,o.owner_id) and (case when kind='coffee' then o.coffee else o.discount end);
 if coalesce(cardinality(venue_choices),0)=0 then return null;end if;
 t:=clock_timestamp();
 insert into gd_private.welcome_awards(customer_id,cycle_no,kind,threshold,matured_at,expires_at) values(u,a.cycle_no,kind,need,t,t+interval '60 days') returning id into aid;
 insert into gd_private.welcome_award_visits select aid,unnest(chosen);
 insert into gd_private.welcome_award_venues select aid,o.restaurant_id,o.owner_id from gd_private.welcome_offers o where o.restaurant_id=any(venue_choices);
 update gd_private.welcome_accounts set cycle_start=t,cycle_no=cycle_no+1,welcome_available=false where customer_id=u;
 return aid;
end$$;
-- Holds invalidated/contested proofs without deleting vested or redeemed awards. Manual resolution remains a release gate.
create function gd_private.welcome_proof_valid(aid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from gd_private.welcome_awards a where a.id=aid and gd_private.welcome_customer_ok(a.customer_id)
 and (select count(*) from gd_private.welcome_award_visits p join public.visits v on v.id=p.visit_id join public.reviews r on r.visit_id=v.id and r.customer_id=v.customer_id and r.restaurant_id=v.restaurant_id where p.award_id=a.id and v.customer_id=a.customer_id and v.status='confirmed' and r.status='published' and r.rating between 8 and 10 and r.published_at is not null and not exists(select 1 from public.disputes d where d.review_id=r.id and d.status in ('pending','accepted')))=a.threshold)
$$;
create function public.gooddiner_welcome_offer_qa(p_venue uuid,p_coffee boolean,p_discount boolean) returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid:=gd_private.welcome_actor();
begin
 if not gd_private.welcome_active() or p_coffee is null or p_discount is null or not gd_private.welcome_venue_ok(p_venue,u) then raise exception 'WELCOME_DENIED';end if;
 insert into gd_private.welcome_offers values(p_venue,u,p_coffee,p_discount,clock_timestamp()) on conflict(restaurant_id) do update set owner_id=excluded.owner_id,coffee=excluded.coffee,discount=excluded.discount,updated_at=excluded.updated_at;
 return true;
end$$;
create function public.gooddiner_welcome_progress_qa() returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=gd_private.welcome_actor();a gd_private.welcome_accounts%rowtype;n int;rows jsonb;awards jsonb;
begin
 if not gd_private.welcome_customer_ok(u) then raise exception 'WELCOME_DENIED';end if;
 if not gd_private.welcome_enroll(u) then return jsonb_build_object('available',false);end if;
 perform gd_private.welcome_refresh(u);
 select * into a from gd_private.welcome_accounts where customer_id=u;
 select count(*) into n from gd_private.welcome_qualified(u,a.cycle_start);
 select coalesce(jsonb_agg(jsonb_build_object('restaurant_id',v.id,'name',v.name,'positive',x.n,'discount_eligible',exists(select 1 from gd_private.welcome_offers o where o.restaurant_id=v.id and o.discount and gd_private.welcome_venue_ok(o.restaurant_id,o.owner_id))) order by x.n desc,v.id),'[]'::jsonb) into rows from (select venue_id,count(*) n from gd_private.welcome_qualified(u,a.cycle_start) group by venue_id) x join public.restaurants v on v.id=x.venue_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',w.id,'kind',w.kind,'threshold',w.threshold,'expires_at',w.expires_at,'status',case when w.redeemed_at is not null then 'redeemed' when w.expires_at<=clock_timestamp() then 'expired' when not gd_private.welcome_proof_valid(w.id) then 'held' when w.selected_venue is null then 'pending' when not exists(select 1 from gd_private.welcome_award_venues q where q.award_id=w.id and q.restaurant_id=w.selected_venue and gd_private.welcome_venue_ok(q.restaurant_id,q.owner_id)) then 'held' else 'available' end,'selected_venue',w.selected_venue,'code',case when w.redeemed_at is null and w.expires_at>clock_timestamp() and gd_private.welcome_proof_valid(w.id) and exists(select 1 from gd_private.welcome_award_venues q where q.award_id=w.id and q.restaurant_id=w.selected_venue and gd_private.welcome_venue_ok(q.restaurant_id,q.owner_id)) then w.code end,'venues',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name) order by r.name,r.id) from gd_private.welcome_award_venues q join public.restaurants r on r.id=q.restaurant_id where q.award_id=w.id and gd_private.welcome_venue_ok(q.restaurant_id,q.owner_id)),'[]'::jsonb)) order by w.cycle_no desc),'[]'::jsonb) into awards from gd_private.welcome_awards w where w.customer_id=u;
 return jsonb_build_object('available',true,'welcome',a.welcome_available,'threshold',case when a.welcome_available then 5 else 10 end,'positive',n,'venues',rows,'awards',awards);
end$$;
create function public.gooddiner_welcome_claim_qa(p_award uuid,p_venue uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=gd_private.welcome_actor();w gd_private.welcome_awards%rowtype;
begin
 if not gd_private.welcome_active() or not gd_private.welcome_customer_ok(u) then raise exception 'WELCOME_DENIED';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gooddiner-welcome:'||u::text,0));
 select * into w from gd_private.welcome_awards where id=p_award and customer_id=u for update;
 if not found or w.redeemed_at is not null or w.expires_at<=clock_timestamp() or not gd_private.welcome_proof_valid(w.id) or not exists(select 1 from gd_private.welcome_award_venues v where v.award_id=w.id and v.restaurant_id=p_venue and gd_private.welcome_venue_ok(v.restaurant_id,v.owner_id)) or (w.selected_venue is not null and w.selected_venue<>p_venue) then raise exception 'WELCOME_UNAVAILABLE';end if;
 if w.code is null then update gd_private.welcome_awards set selected_venue=p_venue,code='GDW-'||upper(replace(gen_random_uuid()::text,'-','')) where id=w.id returning * into w;end if;
 return jsonb_build_object('id',w.id,'code',w.code,'kind',w.kind,'expires_at',w.expires_at);
end$$;
create function public.gooddiner_welcome_redeem_qa(p_venue uuid,p_visit uuid,p_code text) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=gd_private.welcome_actor();v public.visits%rowtype;w gd_private.welcome_awards%rowtype;
begin
 if not gd_private.welcome_active() or not gd_private.welcome_venue_ok(p_venue,actor) or p_code is null or p_code !~ '^GDW-[0-9A-F]{32}$' then raise exception 'WELCOME_DENIED';end if;
 select * into v from public.visits where id=p_visit and restaurant_id=p_venue and status='confirmed' and visited_on=(now() at time zone 'Europe/Rome')::date and checked_in_at<=clock_timestamp() for update;
 if not found then raise exception 'WELCOME_UNAVAILABLE';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gooddiner-welcome:'||v.customer_id::text,0));
 select * into w from gd_private.welcome_awards where customer_id=v.customer_id and code=p_code and selected_venue=p_venue for update;
 if not found or w.redeemed_at is not null or w.expires_at<=clock_timestamp() or v.checked_in_at<=w.matured_at or not gd_private.welcome_proof_valid(w.id) or not exists(select 1 from gd_private.welcome_award_venues q where q.award_id=w.id and q.restaurant_id=p_venue and q.owner_id=actor) or exists(select 1 from gd_private.welcome_awards where redeemed_visit_id=v.id) or exists(select 1 from public.vouchers where redeemed_visit_id=v.id) then raise exception 'WELCOME_UNAVAILABLE';end if;
 update gd_private.welcome_awards set redeemed_at=clock_timestamp(),redeemed_visit_id=v.id where id=w.id;
 return jsonb_build_object('ok',true,'kind',w.kind,'discount_percent',case when w.kind='discount20' then 20 end);
end$$;
-- Automatic fixture issuance. Production cutover must replace (not supplement) legacy voucher issuance
-- and coordinate locks, privacy retention and appeal rules. No activation of this trigger outside fixture.
create function gd_private.welcome_on_review_qa() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='published' and new.rating between 8 and 10 and (tg_op='INSERT' or old.status is distinct from new.status or old.rating is distinct from new.rating) then perform gd_private.welcome_refresh(new.customer_id);end if;return new;
end$$;
create trigger welcome_review_fixture after insert or update of status,rating on public.reviews for each row execute function gd_private.welcome_on_review_qa();
revoke all on function gd_private.welcome_active(),gd_private.welcome_actor(),gd_private.welcome_customer_ok(uuid),gd_private.welcome_venue_ok(uuid,uuid),gd_private.welcome_enroll(uuid),gd_private.welcome_qualified(uuid,timestamptz),gd_private.welcome_refresh(uuid),gd_private.welcome_proof_valid(uuid),gd_private.welcome_on_review_qa() from public,anon,authenticated,service_role;
revoke all on function public.gooddiner_welcome_offer_qa(uuid,boolean,boolean),public.gooddiner_welcome_progress_qa(),public.gooddiner_welcome_claim_qa(uuid,uuid),public.gooddiner_welcome_redeem_qa(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.gooddiner_welcome_offer_qa(uuid,boolean,boolean),public.gooddiner_welcome_progress_qa(),public.gooddiner_welcome_claim_qa(uuid,uuid),public.gooddiner_welcome_redeem_qa(uuid,uuid,text) to authenticated;
commit;
