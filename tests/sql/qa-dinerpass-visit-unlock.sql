-- Synthetic only; after Studio MFA contract. Exercise actual collection and award functions.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database() <> 'gooddiner_qa' THEN RAISE EXCEPTION 'QA database only'; END IF; END $$;
ALTER TABLE auth.users ADD COLUMN created_at timestamptz DEFAULT now();
ALTER TABLE gd_private.signup_invites ADD COLUMN used_by uuid;
ALTER TABLE gd_private.dinerpass_catalog ADD COLUMN artwork_path text;
ALTER TABLE gd_private.dinerpass_unlocks ALTER COLUMN unlocked_at SET DEFAULT now(),ADD UNIQUE(customer_id,code);
CREATE TABLE gd_private.dinerpass_selection(customer_id uuid PRIMARY KEY,code text);
CREATE TABLE gd_private.andruwear_welcome_slots(slot smallint PRIMARY KEY,customer_id uuid UNIQUE);
INSERT INTO gd_private.dinerpass_catalog(code,name,threshold,theme,enabled,edition_kind) VALUES
 ('original','Original',0,'original',true,'achievement'),
 ('qa-first-visit','Prima visita',1,'explorer',true,'achievement'),
 ('qa-second-venue','Secondo locale',2,'icon',true,'achievement'),
 ('qa-third-venue','Terzo locale',3,'legend',true,'achievement'),
 ('andruwear-welcome','Andruwear',0,'original',true,'achievement');
CREATE OR REPLACE FUNCTION gd_private.award_andruwear_welcome()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare last_slot integer;
begin
 -- Serialize all awards; numbers are never recycled, including after account deletion.
 if exists(select 1 from gd_private.andruwear_welcome_slots where slot=100) then return; end if;
 perform pg_catalog.pg_advisory_xact_lock(1942106100::bigint);
 select coalesce(max(slot),0) into last_slot from gd_private.andruwear_welcome_slots;
 if last_slot>=100 then return; end if;
 if not exists(select 1 from gd_private.dinerpass_catalog where code='andruwear-welcome' and enabled) then return; end if;
 with eligible as (
  select p.id,u.email_confirmed_at,u.created_at
  from public.profiles p join auth.users u on u.id=p.id
  where p.role='customer' and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
   and not exists(select 1 from public.restaurants r where r.owner_id=p.id)
   and not exists(select 1 from public.merchant_applications a where a.applicant_id=p.id)
   and not exists(select 1 from gd_private.signup_invites i where i.used_by=p.id and i.purpose='merchant' and i.used_at is not null)
   and not exists(select 1 from gd_private.andruwear_welcome_slots s where s.customer_id=p.id)
  order by u.email_confirmed_at,u.created_at,p.id limit (100-last_slot)
 ), awarded as (
  insert into gd_private.andruwear_welcome_slots(slot,customer_id)
  select (last_slot+row_number() over(order by email_confirmed_at,created_at,id))::smallint,id from eligible
  returning customer_id
 ), unlocked as (
  insert into gd_private.dinerpass_unlocks(customer_id,code)
  select customer_id,'andruwear-welcome' from awarded on conflict do nothing returning customer_id,code
 )
 insert into gd_private.dinerpass_selection(customer_id,code)
 select customer_id,code from unlocked on conflict(customer_id) do nothing;
end $function$;

-- Earlier fixtures used a void stub. Replace only that synthetic dependency.
DROP FUNCTION gd_private.sync_dinerpass_unlocks(uuid);
CREATE OR REPLACE FUNCTION gd_private.sync_dinerpass_unlocks(p_customer uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n integer;
begin
 perform gd_private.award_andruwear_welcome();
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_customer::text,9421));
 n:=gd_private.dinerpass_progress(p_customer);
 insert into gd_private.dinerpass_unlocks(customer_id,code)
 select p_customer,c.code from gd_private.dinerpass_catalog c where c.enabled and c.code<>'andruwear-welcome' and c.threshold<=n
 on conflict do nothing;
 return n;
end $function$;

CREATE OR REPLACE FUNCTION public.my_dinerpass_collection()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); n integer; chosen text;
begin
 if uid is null or not exists(select 1 from public.profiles p where p.id=uid)
 or exists(select 1 from public.restaurants r where r.owner_id=uid) then raise exception 'ACCESSO_CLIENTE_RICHIESTO';end if;
 n:=gd_private.sync_dinerpass_unlocks(uid);
 select s.code into chosen from gd_private.dinerpass_selection s join gd_private.dinerpass_catalog c on c.code=s.code and c.enabled where s.customer_id=uid;
 return jsonb_build_object('progress',n,'selected',coalesce(chosen,'original'),'cards',
 (select jsonb_agg(jsonb_build_object('code',c.code,'name',c.name,'threshold',c.threshold,'theme',c.theme,'artwork_path',c.artwork_path,'artwork_revision',a.revision,'unlocked',u.code is not null) order by c.threshold,c.code)
 from gd_private.dinerpass_catalog c left join gd_private.dinerpass_artwork a on a.code=c.code left join gd_private.dinerpass_unlocks u on u.code=c.code and u.customer_id=uid where c.enabled and (c.code<>'andruwear-welcome' or u.code is not null)));
end $function$;
REVOKE ALL ON FUNCTION gd_private.sync_dinerpass_unlocks(uuid),gd_private.award_andruwear_welcome(),public.my_dinerpass_collection() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.my_dinerpass_collection() TO authenticated;
-- Create a verified third venue; use an existing synthetic customer and no new review.
INSERT INTO public.restaurants(id,owner_id,verified_at,suspended_at,name,city) VALUES ('20000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001',now(),NULL,'Locale QA aggiuntivo','QA');
SELECT public.qa_assert(NOT has_function_privilege('anon','public.my_dinerpass_collection()','EXECUTE'),'anonymous collection denied');
SET ROLE authenticated;
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000002',false);
SELECT public.qa_assert((public.my_dinerpass_collection()->>'progress')::int=1,'collection counts one distinct verified venue');
SELECT public.qa_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(public.my_dinerpass_collection()->'cards') c WHERE c->>'code'='qa-first-visit' AND (c->>'unlocked')::boolean),'first visit unlocks card');
RESET ROLE;
-- The new visit has no associated review. A repeat visit to the same venue must not double count.
INSERT INTO public.visits(id,restaurant_id,customer_id,status,checked_in_at,scanned_by,visited_on) VALUES
 ('30000000-0000-4000-8000-000000000021','20000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000002','confirmed',now()-interval '10 minutes','10000000-0000-4000-8000-000000000001',current_date),
 ('30000000-0000-4000-8000-000000000022','20000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000002','confirmed',now()-interval '5 minutes','10000000-0000-4000-8000-000000000001',current_date);
SELECT public.qa_assert(NOT EXISTS(SELECT 1 FROM public.reviews WHERE visit_id IN ('30000000-0000-4000-8000-000000000021','30000000-0000-4000-8000-000000000022')),'new visits have no reviews');
SET ROLE authenticated;
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000002',false);
SELECT public.qa_assert((public.my_dinerpass_collection()->>'progress')::int=2,'collection counts new venue without review and ignores duplicate');
SELECT public.qa_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(public.my_dinerpass_collection()->'cards') c WHERE c->>'code'='qa-second-venue' AND (c->>'unlocked')::boolean),'new card unlocked without review');
SELECT public.qa_assert(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.my_dinerpass_collection()->'cards') c WHERE c->>'code'='qa-third-venue' AND (c->>'unlocked')::boolean),'third venue card remains locked');
SELECT public.my_dinerpass_collection();
RESET ROLE;
SELECT public.qa_assert((SELECT count(*)=1 FROM gd_private.dinerpass_unlocks WHERE customer_id='10000000-0000-4000-8000-000000000002' AND code='qa-second-venue'),'repeated sync idempotent');
SELECT public.qa_assert(EXISTS(SELECT 1 FROM gd_private.activity_notification_feed('10000000-0000-4000-8000-000000000002') WHERE event_key='pass:qa-second-venue'),'unlock enters notification feed after collection sync');
SELECT public.qa_assert(NOT EXISTS(SELECT 1 FROM gd_private.activity_notification_feed('10000000-0000-4000-8000-000000000003') WHERE event_key='pass:qa-second-venue'),'unlock notification isolated');
SELECT public.qa_assert((SELECT count(*)=1 FROM gd_private.andruwear_welcome_slots WHERE customer_id='10000000-0000-4000-8000-000000000002'),'welcome edition allocated once');
SELECT public.qa_assert(NOT EXISTS(SELECT 1 FROM public.vouchers),'no review reward generated');
UPDATE public.visits SET status='cancelled' WHERE id IN ('30000000-0000-4000-8000-000000000021','30000000-0000-4000-8000-000000000022');
SET ROLE authenticated;
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000002',false);
SELECT public.qa_assert((public.my_dinerpass_collection()->>'progress')::int=1,'cancelled visits no longer count');
SELECT public.qa_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(public.my_dinerpass_collection()->'cards') c WHERE c->>'code'='qa-second-venue' AND (c->>'unlocked')::boolean),'earned card preserved after visit cancellation');
SELECT set_config('gd.qa.uid','10000000-0000-4000-8000-000000000001',false);
SELECT public.qa_expect_error($q$SELECT public.my_dinerpass_collection()$q$,'ACCESSO_CLIENTE_RICHIESTO','merchant collection denied');
RESET ROLE;
\echo 'PASS collection sync, award and notification without review; no live notifications'
