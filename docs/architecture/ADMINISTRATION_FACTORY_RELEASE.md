# Administration Factory production release

## Release hold

The approved baseline is `4bfb4094722b3b332a253a14477dff01e5cc5e63`. The release preparation follow-up only routes the legacy Complimentary page to the unified wizard, adds a catalog regression, and records this plan. Package A `33a44b8b8d78ea8e48ae8ff7cc1d65d393a3b04f` is an ancestor. The Package B fulfillment migration and Make adapter are excluded. The legacy Make SQL test in Package A is test evidence, not an integration change.

Official targets are GitHub `tony202022-cpu/assessment-app-nextjs`, Vercel team `tonys-projects-235847da` and project `assessment-app-nextjs`, production domain `app.careerlabsai.com`, staging Supabase `gqxioyjyssrahwctqfgf`, and production Supabase `nktudlclsxorfcdifvsm`. The last known production Git SHA is `0cf5d70894f0a8c6d82db67c1f6b7508ca123f4b`, which is also the cached local `origin/main`; this is not a verified live deployment or rollback ID. Record the live Vercel deployment ID, exact Git SHA, branch, domain assignment and current plan before any change.

## Database reconciliation

Compare both remote migration ledgers with installed schema definitions and ACLs. Inspect only catalog metadata: governed company and named issuance RPC overloads, start and restore RPCs, full credit management, report throttling, existing assessment registrations, RLS and allowed role execution. A migration marked recorded is not proof its current function matches Git. Confirm service-role-only execution of admin RPCs and verify that historical overloads used by other consumers are unchanged. Capture the old definitions and ACLs privately as rollback material.

Candidate schema delta against cached production Git:

1. `20260923010000_full_credit_management.sql`: reconcile the installed add/remove RPC. If the older definition was applied, prepare a separate forward correction rather than replaying the old version or repairing migration history. Verify the separate restore-credit prerequisite `20260825095443_restore_credit_admin_action.sql` by installed signature, behavior and ACLs.
2. `20261129010626_report_email_throttle.sql`: verify or install the additive shared throttle for Package A.
3. `20261129061427_administrative_individual_eligibility.sql`: verify the compatibility and grants of the existing named RPC; this replaces its eligibility implementation.
4. `20261129082349_registered_administrative_delivery.sql`: versioned admin registration and final named RPC. Apply after its prerequisite or use a reviewed minimal equivalent once the remote state is known. Verify all six registrations, the four premium modes, role grants and the start path.

Do not run a bulk migration push or replay the repository archive. Do not change public prices, the payment paths, access history, or customer rows. This is a candidate inventory, not a verified pending DDL sequence.

## Staging and final confirmation

Use only the existing Vercel project with a protected Preview environment. Before creating a Preview, verify commercial plan eligibility, any budget risks, and isolation by scope. Configure Preview-only Supabase URL and keys for `gqxioyjyssrahwctqfgf`, an explicit trusted Preview HTTPS report origin, and a non-production email setup. Do not reuse production secrets, databases, email delivery, or live integration settings. Do not push to main; its connected Git deployment can go live automatically.

On the exact candidate, verify the legacy redirect and four-by-four premium wizard matrix, representative synthetic issuance, cross-role report restrictions, hosted Arabic PDF, and relevant runtime logs. Local Chromium and Linux PDF evidence are not evidence of a hosted runtime pass. After these pass, present the exact SQL files or reviewed reconciliation patch, production deploy SHA, Vercel rollback ID, and expected hosting cost for the owner's final confirmation.

After approval only: capture rollback artifacts and migrations; apply only the confirmed compatible production DDL to `nktudlclsxorfcdifvsm`; verify live grants and catalog state; stage the reviewed production artifact without assigning traffic if the account supports it; then promote only the verified artifact. Smoke test admin login and redirect, premium catalog, safe test-only issuance if approved, report denial and PDF availability, inspect scoped errors, and open `https://app.careerlabsai.com/admin/access-center` for owner acceptance.

## Rollback

Pause new administrative issuance if it could enlarge the incident. Restore the pinned prior Vercel artifact and verify the production alias and health. Keep compatible additive schema in place. If code or permission compatibility requires a database rollback, restore the captured exact RPC definitions and ACLs in a reviewed transaction; preserve registrations and all issued entitlements, credits, attempts, reports and audits. Do not reset the database, delete deployments or revert live payment integrations.
