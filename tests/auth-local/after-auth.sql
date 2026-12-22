-- Use real GoTrue auth.users; never substitute a synthetic auth table.
do $qa$begin
 if to_regclass('auth.users') is null then raise exception 'Real Auth migrations missing'; end if;
end$qa$;
create or replace function auth.uid() returns uuid language sql stable as $qa$select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)->>'sub')::uuid$qa$;
create or replace function auth.jwt() returns jsonb language sql stable as $qa$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$qa$;
create function gd_private.current_user_email_confirmed() returns boolean language sql stable as $qa$select false$qa$;
create table public.merchant_applications(applicant_id uuid,status text,reviewed_at timestamptz);
alter table public.merchant_applications enable row level security;
