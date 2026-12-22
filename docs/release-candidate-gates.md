# Consolidated release gate

Candidate branch only; no production deployment authorized by this document.

Changing this gate intentionally requests all six isolated integration workflows on the same pull request commit, in addition to the ordinary quality and mobile workflows. Prior green runs on different commits are not release evidence for the combined candidate.

## Required evidence

- Quality and mobile: SEO public pages, private noindex, CSP, PWA update/revalidation, user and merchant navigation.
- Local Auth: real GoTrue, SMTP sink, PostgREST, recovery, MFA, signup attribution.
- Welcome SQL: 500-slot concurrency, 5/10 thresholds, historical vouchers, cutover, redemption and encrypted synthetic restore.
- Booking: capacity and simultaneous requests.
- Staff: invitation and role lifecycle.
- Defensive concurrency: existing isolated checks and rollback.
- Dependency audit: shipping source and pinned runtime versions.

Run tests/sql/hosted-release-readiness.sql read-only against the identified QA project; the summary is not a security certification. Never make a real operator enroll MFA via a fixture or simulate a physical push receipt. Never remove the disposable-only guards in the reward candidates. The hosted rewards migration, admin MFA, device push, booking email delivery, offsite production backup/restore, physical iOS/Android, and legal validation must have separate evidence. A successful CI run is not authorization to release.

No changes to production, billing, credentials, or real customer records. Search Console remains separate pending authorized access.
