-- GoodDiner: daily removal of expired B2B pilot inquiry contact details.
-- Apply ONLY to Supabase project ixczkhmvbjszgmlqznlk.
-- No collection is authorized merely by creating this retention schedule.
-- Retention 90 days is a product default requiring owner/legal approval
-- before activating businessLeadIntakeEnabled in the browser.

create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

-- Candidate change: discard the IP-derived identifier after the 24-hour abuse window.
-- The existing daily schedule means physical removal within the next daily run (normally <48h).
-- Do not apply until tested against the invite/outbox schema in isolated QA.
alter table public.business_pilot_leads alter column source_hash drop not null;

select cron.schedule(
  'gooddiner-pilot-lead-retention',
  '20 3 * * *',
  $job$
  update public.business_pilot_leads set source_hash = null
    where source_hash is not null and created_at < now() - interval '24 hours';
  delete from public.business_pilot_leads where delete_after < now();
  $job$
);

comment on table public.business_pilot_leads is
  'Business inquiry queue with zero client SELECT/INSERT grants. pg_cron clears obsolete IP-derived identifiers and removes expired entries every day; verify outcomes in cron.job_run_details.';
