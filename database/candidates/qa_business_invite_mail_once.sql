-- Only deploy this helper to the isolated GoodDiner QA project.
-- Exactly one explicitly staged job can be claimed, then the mail gate closes.
create function gd_studio_private.business_invite_qa_once(p_expected_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c gd_studio_private.business_invite_control%rowtype; j jsonb;
begin
 select * into c from gd_studio_private.business_invite_control where singleton for update;
 if c.intake_enabled or not c.mail_enabled or c.daily_mail_cap<>1 then raise exception 'QA_MAIL_GATE';end if;
 if (select count(*) from gd_studio_private.business_invite_mail where state='pending' and expires_at>now())<>1
 or not exists(select 1 from gd_studio_private.business_invite_mail where id=p_expected_id and kind='invite' and state='pending' and expires_at>now()) then raise exception 'QA_FIXTURE_MISMATCH';end if;
 j:=gd_studio_private.business_invite_claim();
 if j is null or j->>'id' is distinct from p_expected_id::text or j->>'kind' is distinct from 'invite' then raise exception 'QA_CLAIM_MISMATCH';end if;
 update gd_studio_private.business_invite_control set mail_enabled=false where singleton;
 return j;
end $$;
revoke all on function gd_studio_private.business_invite_qa_once(uuid) from public,anon,authenticated,service_role;
grant execute on function gd_studio_private.business_invite_qa_once(uuid) to service_role;
create function public.gooddiner_business_invite_qa_once(p_expected_id uuid)
returns jsonb language sql set search_path='' as $$select gd_studio_private.business_invite_qa_once(p_expected_id)$$;
revoke all on function public.gooddiner_business_invite_qa_once(uuid) from public,anon,authenticated,service_role;
grant execute on function public.gooddiner_business_invite_qa_once(uuid) to service_role;
