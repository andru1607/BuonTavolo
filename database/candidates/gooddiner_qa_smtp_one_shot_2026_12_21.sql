-- QA-only one-shot SMTP smoke-test ledger. Never apply to production.
begin;
do $$ begin
 if not exists(select 1 from gd_private.booking_email_settings where singleton and not enabled)
 or exists(select 1 from gd_private.booking_email_outbox) then
   raise exception 'QA_SMTP_PRECHECK_FAILED';
 end if;
end $$;
create table public.gd_qa_smtp_probe (
 id text primary key check (id='smtp-2026-12-21'),
 state text not null check (state in ('claimed','accepted','failed','uncertain')),
 claimed_at timestamptz not null default now(),
 finished_at timestamptz
);
alter table public.gd_qa_smtp_probe enable row level security;
revoke all on public.gd_qa_smtp_probe from public,anon,authenticated,service_role;
grant select,insert,update on public.gd_qa_smtp_probe to service_role;
commit;
