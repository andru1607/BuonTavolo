# GoodDiner — compliance checkpoint, 14 December 2026

Status: draft; not deployed, no production database changes. Source: AGCM decision 32067 of 13 October 2026 and Law 34/2026, art. 19–21: https://www.agcm.it/competenze/tutela-del-consumatore/pratiche-commerciali-scorrette/linee-guida-recensioni-online

## Evidence from main
- config.js: reputationSharingEnabled and bookingReputationEnabled are false, personalReviewsEnabled true; rewardsEnabled was true.
- database/gooddiner_reward_wallet.sql: reward_positive_count counts published reviews rated >=8; reward_action uses that count at claim and redemption, reward_reconcile reacts to review changes.
- official.js: reward wallet promotes positive reviews; existing UI flag gates various reward actions. Client flags are not security boundaries.
- Open drafts #115 and #116 describe structured review criteria disabled in public and isolated SQL tests, not a production migration.

## Candidate and release gate
The draft hides the old reward progress and disables the public rewards flag. The historical SQL is unchanged. Do NOT merge or deploy this candidate alone: first inspect live business_features and all reward/voucher generation paths read-only, quantify pending/available/redeemed vouchers without disclosing identities, preserve previously acquired rights and agree a transition with legal counsel. Test the final server-side pause and UI together, including direct authenticated RPC bypass, booking-linked vouchers, pending claims, redemption of existing vouchers and rollback without data deletion. A broad server flag shutdown may interrupt legitimate redemption and is not authorized by this draft.

## Next acceptance criteria
1. Restaurant reviews: verify actual visit and eligible reviewer on server, submit within statutory 30-day window, one review per visit, audit authenticity, neutral moderation/appeals, published policy, removal/retention rights reviewed against law. No reward based on writing, editing, removing or scoring a review.
2. Guest data: keep cross-venue sharing off on client AND server; no automatic subjective score for no-show; private factual status scoped to the booking venue, contestable by customer, retention and legal basis reviewed. Existing personal-review data not deleted. DPIA/legal review before enabling scoring.
3. DinerPass: base new rewards on independent verified visits; do not silently convert legacy review milestones; separate collectibles and promotional benefit terms. Verify operation-a-premio rules before activation.
4. Verify all existing feature flags, DB grants/RLS, alternate RPCs, service worker cache, UI labels and mobile access. Confirm tests on an isolated database, no live fixtures, and CI for the exact release commit.
5. Business disclosures: no mandatory fees at launch, future fee model clear, no billing enabled. Owner identity and domain contact must be supplied by Alex and validated; do not invent them.

## Test status
Only static source inspection and edits performed here; automated CI/browser/DB tests and legal sign-off pending. No claim of compliance certification. No production deploy, database migration or Studio changes.
