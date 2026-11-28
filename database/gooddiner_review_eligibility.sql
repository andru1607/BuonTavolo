-- GoodDiner: approved product controls. No disclosure gate changes or deletion.
create table gd_private.review_eligibility (
 customer_id uuid primary key references public.profiles(id) on delete cascade,
 adult_verified_at timestamptz,
 adult_method text check(adult_method in ('operator_in_person','operator_remote')),
 adult_operator uuid references public.profiles(id) on delete set null,
 review_consent_at timestamptz,
 review_notice_version text,
 check((adult_verified_at is null)=(adult_method is null)),
 check((review_consent_at is null)=(review_notice_version is null))
);
create table gd_private.review_eligibility_events (
 id bigint generated always as identity primary key,
 customer_id uuid not null references public.profiles(id) on delete cascade,
 actor_id uuid references public.profiles(id) on delete set null,
 event_kind text not null check(event_kind in ('adult_verified','adult_revoked','review_allowed','review_revoked')),
 recorded_at timestamptz not null default clock_timestamp(),
 method_or_version text
);
alter table gd_private.review_eligibility enable row level security;
alter table gd_private.review_eligibility_events enable row level security;
revoke all on gd_private.review_eligibility,gd_private.review_eligibility_events from public,anon,authenticated;
revoke all on sequence gd_private.review_eligibility_events_id_seq from public,anon,authenticated;
-- Internal helper, only callable through guarded functions or by operator SQL.
create function gd_private.review_eligible(p_customer uuid,p_visit_at timestamptz default null)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from gd_private.review_eligibility e
 where e.customer_id=p_customer and e.adult_verified_at is not null and e.review_consent_at is not null
 and e.review_notice_version='review-consent-v1'
 and (p_visit_at is null or (e.adult_verified_at<=p_visit_at and e.review_consent_at<=p_visit_at)))
$$;
revoke all on function gd_private.review_eligible(uuid,timestamptz) from public,anon,authenticated;
create function public.my_review_eligibility()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid(); out_json jsonb;
begin
 if uid is null or not exists(select 1 from public.profiles where id=uid) or exists(select 1 from public.restaurants where owner_id=uid) then raise exception 'ACCESSO_CLIENTE_RICHIESTO'; end if;
 select jsonb_build_object('adult_verified',adult_verified_at is not null,'review_allowed',review_consent_at is not null,'notice_version',review_notice_version)
 into out_json from gd_private.review_eligibility where customer_id=uid;
 return coalesce(out_json,'{"adult_verified":false,"review_allowed":false,"notice_version":null}'::jsonb);
end $$;
revoke all on function public.my_review_eligibility() from public,anon,authenticated;
grant execute on function public.my_review_eligibility() to authenticated;
create function public.set_my_review_consent(p_allow boolean,p_notice_version text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); stamp timestamptz:=clock_timestamp();
begin
 if uid is null or p_allow is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from public.profiles where id=uid) or exists(select 1 from public.restaurants where owner_id=uid) then raise exception 'ACCESSO_CLIENTE_RICHIESTO'; end if;
 if p_allow and p_notice_version is distinct from 'review-consent-v1' then raise exception 'INFORMATIVA_NON_VALIDA'; end if;
 perform 1 from public.profiles where id=uid for update;
 insert into gd_private.review_eligibility(customer_id) values(uid) on conflict do nothing;
 if p_allow then
  update gd_private.review_eligibility set review_consent_at=stamp,review_notice_version=p_notice_version where customer_id=uid and review_consent_at is null;
  if found then insert into gd_private.review_eligibility_events(customer_id,actor_id,event_kind,method_or_version) values(uid,uid,'review_allowed',p_notice_version);end if;
 else
  update gd_private.review_eligibility set review_consent_at=null,review_notice_version=null where customer_id=uid and review_consent_at is not null;
  if found then insert into gd_private.review_eligibility_events(customer_id,actor_id,event_kind) values(uid,uid,'review_revoked');end if;
  perform public.revoke_dinerpass_sharing();
 end if;
 return public.my_review_eligibility();
end $$;
revoke all on function public.set_my_review_consent(boolean,text) from public,anon,authenticated;
grant execute on function public.set_my_review_consent(boolean,text) to authenticated;
-- Operator must actually verify age outside GoodDiner, not accept a checkbox as proof.
-- No birth date, document number, image or free text is accepted.
create function public.record_review_adult_check(p_customer uuid,p_verified boolean,p_method text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not gd_private.current_user_email_confirmed() or not exists(select 1 from gd_studio_private.operators where user_id=actor) then raise exception 'OPERATORE_NON_AUTORIZZATO';end if;
 if p_verified is null or (p_verified and (p_method is null or p_method not in ('operator_in_person','operator_remote'))) or (not p_verified and p_method is not null) then raise exception 'VERIFICA_NON_VALIDA';end if;
 if p_customer=actor or not exists(select 1 from public.profiles where id=p_customer) or exists(select 1 from public.restaurants where owner_id=p_customer) then raise exception 'CLIENTE_NON_VALIDO';end if;
 perform 1 from public.profiles where id=p_customer for update;
 insert into gd_private.review_eligibility(customer_id) values(p_customer) on conflict do nothing;
 if p_verified then
  update gd_private.review_eligibility set adult_verified_at=coalesce(adult_verified_at,clock_timestamp()),adult_method=p_method,adult_operator=actor where customer_id=p_customer;
 else
  update gd_private.review_eligibility set adult_verified_at=null,adult_method=null,adult_operator=actor where customer_id=p_customer;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_customer::text,9412));
  update gd_private.reputation_token_choices c set revoked_at=clock_timestamp() from gd_private.visit_tokens t where t.id=c.token_id and t.customer_id=p_customer and c.revoked_at is null;
  update gd_private.booking_reputation_grants set revoked_at=clock_timestamp() where customer_id=p_customer and revoked_at is null;
 end if;
 insert into gd_private.review_eligibility_events(customer_id,actor_id,event_kind,method_or_version) values(p_customer,actor,case when p_verified then 'adult_verified' else 'adult_revoked' end,p_method);
end $$;
revoke all on function public.record_review_adult_check(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.record_review_adult_check(uuid,boolean,text) to authenticated;
-- Guard every new review, including alternate write paths. No backdated consent.
create function gd_private.require_review_eligibility()
returns trigger language plpgsql security definer set search_path='' as $$
declare visit_at timestamptz;
begin
 perform 1 from public.profiles where id=new.customer_id for update;
 select v.checked_in_at into visit_at from public.visits v where v.id=new.visit_id and v.customer_id=new.customer_id and v.restaurant_id=new.restaurant_id and v.status='confirmed';
 if visit_at is null or not gd_private.review_eligible(new.customer_id,visit_at) then raise exception 'RECENSIONE_NON_AUTORIZZATA_DAL_CLIENTE';end if;
 return new;
end $$;
revoke all on function gd_private.require_review_eligibility() from public,anon,authenticated;
create trigger gd_require_review_eligibility before insert on public.reviews for each row execute function gd_private.require_review_eligibility();
-- A future enabled sharing endpoint must not accept an unverified/non-consenting account.
create function gd_private.require_sharing_eligibility()
returns trigger language plpgsql security definer set search_path='' as $$
declare uid uuid;
begin
 if tg_table_name='reputation_token_choices' then
  if tg_op='UPDATE' and new.revoked_at is not null then return new;end if;
  select customer_id into uid from gd_private.visit_tokens where id=new.token_id;
 else
  if new.revoked_at is not null then return new;end if;
  uid:=new.customer_id;
 end if;
 if not gd_private.review_eligible(uid) then raise exception 'CONDIVISIONE_NON_AUTORIZZATA_DAL_CLIENTE';end if;
 return new;
end $$;
revoke all on function gd_private.require_sharing_eligibility() from public,anon,authenticated;
create trigger gd_require_qr_sharing_eligibility before insert or update on gd_private.reputation_token_choices for each row execute function gd_private.require_sharing_eligibility();
create trigger gd_require_booking_sharing_eligibility before insert or update on gd_private.booking_reputation_grants for each row execute function gd_private.require_sharing_eligibility();
