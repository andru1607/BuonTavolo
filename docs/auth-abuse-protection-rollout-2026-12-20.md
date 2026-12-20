# GoodDiner — coordinated Auth anti-abuse rollout (20 December 2026)

Candidate only: no Supabase Auth change, no new accounts, no payment or plan upgrade. Founder confirmed customer signup without invite, merchants with one-use invite, password security without new unapproved costs. Rewards backend remains unchanged; do not activate the consumer promotion or change existing rights until legal review.

## Preparation
- Main client already supports Turnstile for signup, sign-in, recovery and resend. Studio uses the same Supabase Auth endpoint; candidate adds its own identical browser adapter, public configuration and CAPTCHA payload for password login. Refresh, MFA and existing sessions unchanged. No fake production key.
- Review every other application using the same Auth project before enabling CAPTCHA globally. Identify the real Studio origin in Vercel. Create a Turnstile widget for only verified app and Studio hostnames; choose managed mode. Do not copy secret keys into GitHub, Notion, chat, logs or frontend. The public site key may be added to both config files; the secret belongs only in Supabase Auth dashboard.
- Supabase documentation: https://supabase.com/docs/guides/auth/auth-captcha and https://supabase.com/docs/guides/auth/rate-limits . Leaked password protection requires Pro or higher: https://supabase.com/docs/guides/auth/password-security . No upgrade without explicit approval.
- In Auth dashboard inspect actual rate limits, email confirmation, minimum password length and existing custom SMTP. Preserve email confirmation, merchant invite and anonymous blocking. Target at least 10-character minimum for new/reset passwords, not forced password resets. Do not log passwords or change SMTP. Assess abuse limits against launch traffic; do not guess live settings.

## Gates and sequence
1. Confirm actual Studio deployment/source/host and other Auth consumers. Test real Turnstile in an isolated environment with synthetic accounts, using official test keys only there, never in live config. Missing/expired/replayed/invalid challenge must fail server-side; direct API without token must fail. Confirm fresh challenge on retry.
2. Prove ordinary customer registration and email confirmation, merchant valid/invalid/used invite, login, reset, resend, Studio operator login and existing session refresh. Test Safari installed PWA and Android, provider blocked/network loss, MFA/restore. Do not register test users on live Studio statistics.
3. Coordinate maintenance window: release both frontend configs with verified public key and verify challenge rendering, then enable provider and secret in Supabase Auth. Do not enable server CAPTCHA before both clients are deployed and tested. If any login or recovery path fails, stop and restore the previous coordinated Auth/client configuration using authorized dashboard; preserve existing sessions and records. Verify provider enforcement with a safe authorized negative test in isolated environment and inspect actual operational signals before launch.
4. Record exact deployment IDs and verification. Client checks alone are not bot protection; no declaration of readiness based on this code or dashboard status alone.

## Pending
Turnstile widget and secret not supplied/configured; connectors cannot manage Cloudflare or Supabase Auth settings in this session. No new account or secret needed in conversation. User must authorize/setup via the official dashboards. No production changes.
