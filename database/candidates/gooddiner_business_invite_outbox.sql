-- Candidate only. Depends on gooddiner_studio_push.sql for the operator session check.
-- Disabled by default; no live intake, email, scheduler or production activation.
create table gd_studio_private.business_invite_control(
 singleton boolean primary key default true check(singleton),
 intake_enabled boolean not null default false,
 mail_enabled boolean not null default false,
 daily_mail_cap integer not null default 1 check(daily_mail_cap between 1 and 20)
);
insert into gd_studio_private.business_invite_control(singleton) values(true);
create table gd_studio_private.business_invite_mail(
 id uuid primary key default gen_random_uuid(),
 lead_id uuid not null references public.business_pilot_leads(id) on delete cascade,
 kind text not null check(kind in ('received','invite')),
 state text not null default 'pending' check(state in ('pending','leased','accepted','failed','uncertain','expired')),
 code_secret_id uuid,
 verification_note text check(verification_note is null or char_length(verification_note) between 10 and 500),
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null default (now()+interval '7 days'),
 claimed_at timestamptz, lease_id uuid, lease_until timestamptz, finished_at timestamptz,
 unique(lead_id,kind),
 check(kind='invite' or code_secret_id is null)
);
create index business_invite_mail_pending on gd_studio_private.business_invite_mail(state,created_at);
alter table gd_studio_private.business_invite_control enable row level security;
alter table gd_studio_private.business_invite_mail enable row level security;
revoke all on gd_studio_private.business_invite_control,gd_studio_private.business_invite_mail from public,anon,authenticated,service_role;

create function gd_studio_private.business_invite_delete_secret()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.code_secret_id is not null then delete from vault.secrets where id=old.code_secret_id;end if;
 return old;
end $$;
revoke all on function gd_studio_private.business_invite_delete_secret() from public,anon,authenticated,service_role;
create trigger business_invite_delete_secret after delete on gd_studio_private.business_invite_mail for each row execute function gd_studio_private.business_invite_delete_secret();

create function gd_studio_private.business_invite_receive(p_restaurant text,p_city text,p_email text,p_hash text,p_contact boolean)
returns text language plpgsql security definer set search_path='' as $$
declare lid uuid;
begin
 if not exists(select 1 from gd_studio_private.business_invite_control where singleton and intake_enabled and mail_enabled) then raise exception 'INTAKE_DISABLED';end if;
 if p_contact is distinct from true or coalesce(char_length(btrim(p_restaurant)),0) not between 3 and 100 or coalesce(char_length(btrim(p_city)),0) not between 2 and 100 or coalesce(char_length(p_email),0) not between 5 and 254 or coalesce(p_email,'') !~ '^[^[:space:]@<>;,]+@[^[:space:]@<>;,]+\.[^[:space:]@<>;,]+$' or coalesce(p_hash,'') !~ '^[a-f0-9]{64}$' then raise exception 'INVALID_LEAD';end if;
 perform pg_advisory_xact_lock(hashtextextended('gooddiner-business:'||p_hash,0));
 if (select count(*) from public.business_pilot_leads where source_hash=p_hash and created_at>=now()-interval '24 hours')>=3 then return 'rate_limited';end if;
 insert into public.business_pilot_leads(restaurant_name,city,contact_email,source_hash,contact_requested)
 values(btrim(p_restaurant),btrim(p_city),lower(p_email),p_hash,true) on conflict do nothing returning id into lid;
 if lid is not null then insert into gd_studio_private.business_invite_mail(lead_id,kind) values(lid,'received');end if;
 return 'received';
end $$;
revoke all on function gd_studio_private.business_invite_receive(text,text,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function gd_studio_private.business_invite_receive(text,text,text,text,boolean) to service_role;
create function public.gooddiner_business_invite_receive(p_restaurant text,p_city text,p_email text,p_hash text,p_contact boolean)
returns text language sql set search_path='' as $$select gd_studio_private.business_invite_receive(p_restaurant,p_city,p_email,p_hash,p_contact)$$;
revoke all on function public.gooddiner_business_invite_receive(text,text,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.gooddiner_business_invite_receive(text,text,text,text,boolean) to service_role;

create function gd_studio_private.business_invite_operator(p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); sid_text text:=auth.jwt()->>'session_id'; lid uuid; lead public.business_pilot_leads%rowtype;
 note text; code text; secret_id uuid; ready boolean;
begin
 if coalesce(sid_text,'') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then raise exception 'STUDIO_ACCESS_DENIED' using errcode='42501';end if;
 if not gd_studio_private.studio_push_session_valid(uid,sid_text::uuid) then raise exception 'STUDIO_ACCESS_DENIED' using errcode='42501';end if;
 select intake_enabled and mail_enabled into ready from gd_studio_private.business_invite_control where singleton;
 if p_action='status' then
  return jsonb_build_object('ready',ready,'requests',coalesce((select jsonb_agg(to_jsonb(q)) from (select lead_id,kind,state,finished_at from gd_studio_private.business_invite_mail order by created_at desc limit 200) q),'[]'::jsonb));
 end if;
 lid:=(p_payload->>'id')::uuid;
 select * into lead from public.business_pilot_leads where id=lid for update;
 if not found then raise exception 'LEAD_NOT_FOUND';end if;
 if p_action='contact' then
  insert into gd_studio_private.audit(actor,action,target) values(uid,'business_invite_contact',lid::text);
  return jsonb_build_object('email',lead.contact_email);
 end if;
 if p_action<>'approve' then raise exception 'INVALID_ACTION';end if;
 if not coalesce(ready,false) then raise exception 'INTAKE_DISABLED';end if;
 if p_payload->'verified' is distinct from 'true'::jsonb then raise exception 'VERIFICATION_REQUIRED';end if;
 note:=btrim(p_payload->>'note');
 if coalesce(char_length(note),0) not between 10 and 500 then raise exception 'MOTIVAZIONE_OBBLIGATORIA';end if;
 if lead.status<>'new' then raise exception 'LEAD_NOT_NEW';end if;
 if exists(select 1 from gd_studio_private.business_invite_mail where lead_id=lid and kind='invite') then raise exception 'INVITE_ALREADY_QUEUED';end if;
 code:=gd_private.create_signup_invite('merchant','Studio:'||uid::text,168);
 secret_id:=vault.create_secret(code,'gd_business_invite_'||lid::text,'One-use merchant invite mail, delete after delivery');
 insert into gd_studio_private.business_invite_mail(lead_id,kind,code_secret_id,expires_at,verification_note) values(lid,'invite',secret_id,now()+interval '7 days',note);
 insert into gd_studio_private.audit(actor,action,target) values(uid,'business_invite_approve',lid::text);
 return jsonb_build_object('queued',true);
end $$;
revoke all on function gd_studio_private.business_invite_operator(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function gd_studio_private.business_invite_operator(text,jsonb) to authenticated;
create function public.gooddiner_studio_business_invite(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language sql set search_path='' as $$select gd_studio_private.business_invite_operator(p_action,p_payload)$$;
revoke all on function public.gooddiner_studio_business_invite(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.gooddiner_studio_business_invite(text,jsonb) to authenticated;

-- Only the restricted server mail worker may claim. Ambiguous SMTP delivery is
-- never retried automatically; expired leases become uncertain.
create function gd_studio_private.business_invite_claim()
returns jsonb language plpgsql security definer set search_path='' as $$
declare c gd_studio_private.business_invite_control%rowtype; m gd_studio_private.business_invite_mail%rowtype;
 old_secret uuid; code text; recipient text;
begin
 select * into c from gd_studio_private.business_invite_control where singleton for update;
 if not c.mail_enabled then return null;end if;
 for m in select * from gd_studio_private.business_invite_mail where (state='leased' and lease_until<=now()) or (state='pending' and expires_at<=now()) for update skip locked loop
  old_secret:=m.code_secret_id;
  update gd_studio_private.business_invite_mail set state=case when m.state='leased' then 'uncertain' else 'expired' end,code_secret_id=null,lease_id=null,lease_until=null,finished_at=clock_timestamp() where id=m.id;
  if old_secret is not null then delete from vault.secrets where id=old_secret;end if;
 end loop;
 if (select count(*) from gd_studio_private.business_invite_mail where claimed_at>=now()-interval '24 hours')>=c.daily_mail_cap then return null;end if;
 select * into m from gd_studio_private.business_invite_mail where state='pending' and expires_at>now() order by (kind='invite') desc,created_at limit 1 for update skip locked;
 if not found then return null;end if;
 select contact_email into recipient from public.business_pilot_leads where id=m.lead_id;
 if m.kind='invite' then select decrypted_secret into code from vault.decrypted_secrets where id=m.code_secret_id;end if;
 if recipient is null or (m.kind='invite' and code is null) then return null;end if;
 update gd_studio_private.business_invite_mail set state='leased',claimed_at=clock_timestamp(),lease_id=gen_random_uuid(),lease_until=now()+interval '3 minutes' where id=m.id returning * into m;
 return jsonb_build_object('id',m.id,'lease',m.lease_id,'email',recipient,'kind',m.kind,'code',code,'expires_at',to_char(m.expires_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
end $$;
create function gd_studio_private.business_invite_ack(p_id uuid,p_lease uuid,p_result text)
returns boolean language plpgsql security definer set search_path='' as $$
declare m gd_studio_private.business_invite_mail%rowtype;
begin
 if p_result is null or p_result not in ('accepted','failed','uncertain') then raise exception 'INVALID_RESULT';end if;
 select * into m from gd_studio_private.business_invite_mail where id=p_id and lease_id=p_lease and state='leased' for update;
 if not found then return false;end if;
 update gd_studio_private.business_invite_mail set state=p_result,code_secret_id=null,lease_id=null,lease_until=null,finished_at=clock_timestamp() where id=p_id;
 if m.code_secret_id is not null then delete from vault.secrets where id=m.code_secret_id;end if;
 if p_result='accepted' and m.kind='invite' then update public.business_pilot_leads set status='contacted' where id=m.lead_id and status='new';end if;
 return true;
end $$;
revoke all on function gd_studio_private.business_invite_claim(),gd_studio_private.business_invite_ack(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function gd_studio_private.business_invite_claim(),gd_studio_private.business_invite_ack(uuid,uuid,text) to service_role;
create function public.gooddiner_business_invite_claim() returns jsonb language sql set search_path='' as $$select gd_studio_private.business_invite_claim()$$;
create function public.gooddiner_business_invite_ack(p_id uuid,p_lease uuid,p_result text) returns boolean language sql set search_path='' as $$select gd_studio_private.business_invite_ack(p_id,p_lease,p_result)$$;
revoke all on function public.gooddiner_business_invite_claim(),public.gooddiner_business_invite_ack(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.gooddiner_business_invite_claim(),public.gooddiner_business_invite_ack(uuid,uuid,text) to service_role;
