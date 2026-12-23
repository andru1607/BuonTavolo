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

## Push device permission regression
Registered devices require granted OS/browser permission before sending a test; repeat the check after asynchronous lookup. The UI distinguishes a registered device from an operational push service and offers permission restoration or in-app notifications when appropriate. Regression tests use synthetic browser state; no delivery or device enrollment is claimed.

## Deliberate magnification
Customer viewport allows pinch zoom. Touch manipulation suppresses accidental double-tap zoom without disabling pinch zoom; map and drag rules remain unchanged. Structural regression checks are included; physical zoom, reflow and keyboard testing remain required.

## Studio session persistence
New Studio login defaults to a non-persistent session. Administrators may explicitly opt in on their personal device; previously stored sessions are not revoked by this change. MFA and physical recovery remain separate gates.

## Hosted push readiness
QA-only RPC candidate and reproducible SQL test: incomplete key configuration, missing/stale heartbeat and exact 15-minute boundary must reject subscription and report not ready. Complete synthetic metadata reaches normal subscription validation. The hosted QA migration was applied using the reviewed source hash; the repository adds an explicit QA-schema marker guard for future use. The test rolls back all settings; it does not register a device, send push, verify vault secret contents or verify a real worker. Keep production unchanged and delivery gate open.

## Hosted reward storage, functions and exclusive routing
Applied in order to GoodDiner QA only: qa_welcome_storage_stage1_dec22, qa_welcome_functions_stage2_dec22, qa_welcome_routing_stage3_dec22 (rehearsed and rolled back first), qa_welcome_consent_guard_dec22. Sources in database/candidates/gooddiner_welcome_hosted_qa_*.sql. Original disposable candidates unchanged. Stage 3 additionally checks QA before table locks in the repository; the installed migration had the same guard after locks. Ten RLS tables; 20 reward functions including routing, seven public RPCs but no client grants; one award trigger with status/rating coverage, five original Auth triggers plus three reward triggers. Preserve the existing legacy reconciliation trigger. Program and routing cutoff infinity, program disabled, no cohort/proof/award data. Never activate without synchronizing an explicitly approved cutoff and all gates. Consent checks reuse gd_private.review_eligible.
Hosted SQL lifecycle (tests/sql/hosted-welcome-lifecycle-qa.sql): actual Auth insert/update triggers with synthetic QA fixture accounts, simulated JWT/session claims, slot 500 and 501, no ordinary attribution or late metadata proof, 5/10 thresholds, 25 distinct-day reviews with three criteria, historical and new issuance exclusion, foreign-account claim denial, idempotent claim and single redemption; all rolled back. Separate tests/sql/hosted-welcome-consent-qa.sql tests obsolete, valid, withdrawn consent with rollback. No HTTP, physical QR or real device delivery proof. Local real Auth/PostgREST CI and isolated concurrency tests remain separate. No live marketing activation or production release.
QA Vercel project not Git-linked; current repo config targets production. Do not deploy raw candidate into QA without verified environment-specific build and isolation. No MFA factor enrollment, SMTP/push credentials, production backup/restore or legal acceptance claimed.

## Structured review and check-in API closure (hosted QA)
Migration qa_rpc_review_checkin_dec23: one direct authenticated SECURITY DEFINER grant removed (legacy single-score review endpoint); internal structured-review call retained. QA only; old production clients still need coordinated three-score UI before production revocation. Check-in rejects suspended/deleted/unconfirmed customers, self-check-in, and inactive merchant; issue_guest_qr uses the existing confirmed active account helper. Hosted SQL tests verify review 8/9/7 -> 8, missing criterion, cross-merchant denial, duplicate denial, legacy ACL, suspended QR and unconsumed rejected token. No-identity surface now 44: 39 expected denials and five safe empty responses. This is not a full HTTP or MFA certification.

## Unified editorial workspace
Shared heading hierarchy and utility surfaces, accessible help center, marketing workspace, review form feedback, identity-consistent colour and spacing. Existing customer home, partner directory, booking, agenda, wallet, profile, auth and public pages remain covered by the full mobile suite. Added targeted four-profile customer/merchant help and merchant marketing checks. No functionality or commercial gates changed. Physical devices and visual approval remain separate.

## Approved startup mark motion
Original inline GD mark geometry retained; CSS-only one-shot composition of both white paths, lavender star and wordmark on the approved plum background (0.98 seconds). No JavaScript timer, minimum loading delay, extra asset, SDK/session change or replay during navigation. Reduced-motion mode is static; no-script fallback visible. Isolated mobile Auth audit pauses only the fixture module to inspect startup and records screenshots and the reduced-motion check; physical launch still separate.

## Priority: coordinated rewards and push first
QA-only activation rehearsal checks synchronized cutoffs, seven authenticated RPC grants inside a rolled-back transaction, historical versus new ordinary account and no bonus consumption. Production program remains unchanged and new rewards stay disabled until a matching deployed UI, verified hosted HTTP and release checks. QA-only worker candidate refuses any non-QA project. Manual bootstrap creates a QA Vault secret and queues a single request to the exact QA worker, no real devices or cron. The startup browser audit uses an inert module only on the first document, then normal navigation; avoids screenshot waiting on a blocked module.

## Reward wallet and activity notification coordination
QA candidate patches the existing activity feed to emit one generic reward event for a valid, unexpired, unredeemed new award while the program is active, preserving legacy notices. The push queue consumes this same feed; read receipts suppress pending push. An explicit verified historical route is returned for eligible legacy customers only, not inferred from an unavailable program. The app preserves historic vouchers and hides historic progress by default in the combined wallet; only the verified legacy response can reveal it. No reward activation, device delivery or production change is authorized by this patch.

The isolated medium reliability test explicitly supplies the welcome release gate and checks both ordinary and coordinated wallet rendering; no hidden historical progress is exposed by default.

## QA automatic push dispatch
One-use, three-minute dispatch tickets replace persistent secrets in the managed pg_net queue. Only a service-role RPC can start a ticket; atomic consumption prevents replay, expiry gates subsequent worker RPCs, and the private digest table has RLS with no client access. Dispatch refuses non-fixture accounts, enabled booking emails or an active browser lease. The five-minute QA schedule must follow a successful manual HTTP invocation; no production scheduling or release. Managed net ACL warnings remain for the later database review. No physical delivery claimed.

## Coordinated hosted QA overlay
Default overlay still disables rewards and removes PWA. Explicit QA-only options enable the wallet and a no-cache service worker, keep registration, recovery and sharing disabled, restrict notification navigation to the exact inbox query and disable marketing export. Reward QR links use the protected QA origin and cannot validate the public domain. The production flag remains false. Deployment and hosted acceptance must precede persistent reward activation; physical delivery is separate.

## QA share-link startup recovery
The protected preview can retain Vercel's `_vercel_share` parameter. Accept only one well-formed share parameter and, when push is enabled, one exact notification inbox parameter. Remove the share parameter from the browser address when possible; never log it. Unknown query parameters and fragments still fail closed with a visible retry screen. A QA-only external startup monitor catches module load failures and an unresolved 25-second startup, with a retry button, while successful app rendering removes the splash normally. Reward module preparation is deadline-bounded. Production source and flags are unchanged.

## QA startup URL normalization after iPhone report
The iPhone now displayed the explicit invalid-address fallback, confirming the overly restrictive URL check. Server-side Vercel protection and the exact QA hostname remain required. Before any Auth or app initialization, normalize to the same-origin root and preserve only a single exact enabled notification inbox query. Discard arbitrary browser-added parameters, duplicate inbox values, promotional/administrative routes and fragments, including Auth callbacks. If history replacement fails, navigate to the clean path without initializing on the dirty URL. Disable URL-based Auth session detection in QA. Tests cover dirty URLs and blocked history. Production flags and source unchanged.

## QA persistent welcome activation
The protected QA preview at 019eb4c5 has passed all nine CI workflows and the owner confirmed it opens on iPhone. The guarded activation script checks fixture-only accounts, signup guard, zero program state and exact seven RPC baseline. Synchronizes both cutoffs, enables the program and grants only the seven named RPCs to authenticated. Old/new cohort assertions run in a subtransaction that rolls back synthetic accounts, sessions and routes; failure aborts activation. No production change, real registration, physical notification or legal release sign-off. Existing five fixture accounts remain historical; real signup is disabled.

## QA booking email activation (outbox only)
Previous SMTP one-shot delivered from info@gooddiner.it with SPF/DKIM/DMARC PASS. This guarded candidate enables only the synthetic QA booking outbox with daily claim limit one; existing bookings are not backfilled. The QA push dispatcher keeps all isolation, ticket and lease guards and allows the narrow email configuration to coexist. No recipient is created, no existing booking or session changed, no SMTP send or new schedule authorized by this SQL. The separate mail worker transport remains gated until its authenticated invocation is verified. Production remains disabled. Rollback: disable QA outbox and restore the exact prior dispatcher definition if needed, without requeuing uncertain delivery.
