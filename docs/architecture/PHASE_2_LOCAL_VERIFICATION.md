# Phase 2 local verification

Use the isolated repair checkout and the unlinked Supabase CLI 2.81.3 local project. Confirm its API is on loopback port 54321 and that the checkout has no production environment file. Start the stack with `npx supabase@2.81.3 --workdir <local-stack> start`. Inspect container health before running tests.

Restore the privately retained, screened schema-only export into an empty local Supabase database with `psql -X -v ON_ERROR_STOP=1 --single-transaction`. Preserve the original export outside Git. The target must be the named local Docker container. The dump represents the installed public schema, including the historical issuance overloads. Do not replay the recovered migrations over it or assume their presence proves that they were recorded in production migration history.

The restored local default ACLs granted execution more broadly than the supplied production catalog. For every public overload of `issue_company_assessment_access_admin_action` (11, 14 and 15 parameters) and `issue_individual_assessment_access_admin_action` (13 parameters), revoke EXECUTE from PUBLIC, anon and authenticated and grant EXECUTE to service_role in **local Postgres only**. Query `has_function_privilege` for all three app roles and require false, false, true respectively before issuance tests.

Load `tests/integration/phase2-assessment-fixtures.sql` locally. These six rows are synthetic registry-compatible identities and capability flags, not copies of the production question banks. Run `phase2-company-issuance.sql` against the same local database. Its test data rolls back.

Run the app on 127.0.0.1:3000 and supply only local API keys through the process environment. Set both Supabase URL variables to `http://127.0.0.1:54321` and `REPORT_EMAIL_LOCAL_TEST=1`. The test application uses SMTP on 127.0.0.1:54325. A separate Mailpit v1.22.3 container publishes SMTP 1025 and its HTTP API 8025 on loopback host ports 54325 and 54329. Start it with `docker start career-labs-phase2-mailpit` when it already exists. Run `node tests/integration/phase2-report-email.mjs` once the app is serving. It uses an example.invalid address and deletes its synthetic attempt and user after the test.

Operational audit observation: the approved schema export used Supabase's temporary `cli_login_postgres` authentication. Its temporary password expires through the managed role lifecycle. The catalog entry can persist. No production role cleanup was performed.

## Browser verification

After building with loopback Supabase settings, run `tests/e2e/run-phase2-local.ps1 -Stack <local-stack>` from the isolated checkout. The runner rejects a linked stack and an unexpected dotenv file and starts the production build on loopback with synthetic admin credentials. Set `PHASE2_LOCALE=ar` before running for the Arabic participant journey. The browser test exercises new-company issuance, existing-company top-ups, and SME complimentary access through a named participant. Its SME question bank is synthetic and does not establish production bank parity. The PDF check prints the authorized HTML report using Chromium and does not call an application PDF route.

In the same isolated app environment, set `ADMIN_ACTIVATION_SECRET` to a synthetic value, `ADMIN_ACTION_ACTOR_ID` to a test-only actor, and grant that actor `assessment-access.company.issue` through `ADMIN_ACTION_CAPABILITIES`. Set `PHASE2_BROWSER_PATH` to the installed Chromium or Edge executable. Run `node tests/e2e/phase2-existing-company.mjs` against localhost:3000. The test creates a uniquely named synthetic company, blocks browser requests to external origins, and leaves the synthetic issuance records available for inspection. It verified the five-stage existing-company wizard, both preview and execution requests, the selected company ID, zero and positive top-ups, and manager-token preservation. The API route previously discarded the existing company ID before action validation.

## Proposed legacy payment recovery

Keep the external scenarios and existing links intact. Before considering a fulfillment change, verify the actual subscribed Stripe event and paid-state predicate. Use a stable purchase identifier to find the recorded fulfillment and the exact legacy token created for it. A repeat purchase with a **different purchase identifier** must remain distinct from a replay, even with the same buyer email.

For new purchases, use one transaction for account resolution, issuance, and the ledger. Evaluate the existing company RPC on staging as the atomic boundary, including token reuse and whether its report visibility preserves buyers' access. Email retries should reuse the recorded entitlement and run separately from credit allocation. For an interrupted historical purchase without a durable purchase key, require reconciliation against its payment evidence before issuing or crediting access. An email match alone does not prove which purchase owns an account or whether a token was already delivered.

## Release and rollback gates

The email route sends only to a verified participant address. Its link carries an attempt ID and optional locale and asks the participant to sign in. The existing bind endpoint issues browser proof only for the owner and the report rechecks visibility. Passwordless or social-only account sign-in on this bridge requires separate verification. Apply the reviewed `20261129010626_report_email_throttle.sql` migration before the new app if approved. It atomically caps delivery reservations at three per participant per 15-minute window. Validate the three role grants with the local procedure before rollout. Rolling back application code can leave the additive table and function in place.

Chromium print generation does not validate the standalone PDF download routes. The SME premium PDF and both legacy MRI print surfaces now check the shared report authorization service before reading the full attempt. The SME premium PDF still returns 501 for Arabic. Arabic standalone delivery remains an explicit release gate.

Use synthetic Mailpit checks and full assessment regressions before proposing a release. Record the deployed baseline, schema fingerprint and verified privileges. Obtain explicit approval before deployment. If email delivery needs to be disabled, restore the 503 containment handler and omit the delivery control. Keep the legacy report-data route closed. Neither application change requires a database rollback.
