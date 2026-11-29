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

Hosted staging database: `gqxioyjyssrahwctqfgf`. For localhost testing, set both Supabase URL variables to that project's HTTPS API URL and supply only its keys in the app process environment. Use a synthetic admin signing secret and `REPORT_EMAIL_LOCAL_TEST=1`; keep production SMTP values out of the process. Keep `REPORT_APP_ORIGIN` unset for loopback tests. For a future approved hosted staging deployment, set `REPORT_APP_ORIGIN` to the exact staging HTTPS origin, and unset `REPORT_EMAIL_LOCAL_TEST`. Leave the production default unchanged.

Linux renderer verification uses `tests/integration/phase2-linux-arabic-pdf.mjs` with the installed locked dependencies and Chromium system libraries. Run it from the checkout in a Linux container with `--network none`. It injects a loopback fixture origin, exercises the real Arabic renderer and packaged Chromium, and asserts a PDF and Cairo font request. This is runtime compatibility evidence for Linux, not a Vercel deployment or a hosted browser test.

Build the test image without including repository contents and mount the checkout read-only when running it:

```powershell
Get-Content -Raw tests/integration/phase2-linux-pdf.Dockerfile | docker build -t career-labs-pdf-linux:local -
docker run --rm --network none --mount "type=bind,source=$((Get-Location).Path),target=/work,readonly" career-labs-pdf-linux:local
```

The email route sends only to a verified participant address. Its link carries an attempt ID and optional locale and asks the participant to sign in. The existing bind endpoint issues browser proof only for the owner and the report rechecks visibility. Password and local Supabase magic-link recovery passed in fresh Chromium contexts. Google continuation uses the existing provider; a Google-enabled staging environment is required for a complete provider test. Apply the reviewed `20261129010626_report_email_throttle.sql` migration before the new app if approved. It atomically caps delivery reservations at three per participant per 15-minute window. Validate the three role grants with the local procedure before rollout. Rolling back application code can leave the additive table and function in place.

The SME premium PDF and both legacy MRI print surfaces check the shared report authorization service before reading the full attempt. The English download retains its PDFMake template. The Arabic SME download prints the authorized Arabic HTML report. The renderer rejects redirects, disables browser JavaScript, and limits asset requests to application styles and fonts. It requires the authorized Arabic report marker before generating a PDF. Local testing uses the installed browser. Hosted deployment must verify the traced Chromium binary and same-origin rendering from the production runtime.

Set `PHASE2_JOURNEY` to `company`, `legacy`, or `sme` before invoking the browser runner. The legacy case uses the Make-style token entry URL without a language parameter. Both Outdoor MRI cases validate wallet consumption and persisted scores. The `-PrintOnly` runner uses a completed local company fixture and checks both legacy paths. Use `PHASE2_PASSWORDLESS=1` for the local Supabase mail-based verification case. On an approved staging deployment, verify Supabase redirect allowlists and the existing Google provider with a synthetic account before releasing social report recovery.

Use synthetic Mailpit checks and full assessment regressions before proposing a release. Record the deployed baseline, schema fingerprint and verified privileges. Obtain explicit approval before deployment. If email delivery needs to be disabled, restore the 503 containment handler and omit the delivery control. Keep the legacy report-data route closed. Neither application change requires a database rollback.
