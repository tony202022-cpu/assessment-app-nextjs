# Phase 2 local verification

Use the isolated repair checkout and the unlinked Supabase CLI 2.81.3 local project. Confirm its API is on loopback port 54321 and that the checkout has no production environment file. Start the stack with `npx supabase@2.81.3 --workdir <local-stack> start`. Inspect container health before running tests.

Restore the privately retained, screened schema-only export into an empty local Supabase database with `psql -X -v ON_ERROR_STOP=1 --single-transaction`. Preserve the original export outside Git. The target must be the named local Docker container. The dump represents the installed public schema, including the historical issuance overloads. Do not replay the recovered migrations over it or assume their presence proves that they were recorded in production migration history.

The restored local default ACLs granted execution more broadly than the supplied production catalog. For every public overload of `issue_company_assessment_access_admin_action` (11, 14 and 15 parameters) and `issue_individual_assessment_access_admin_action` (13 parameters), revoke EXECUTE from PUBLIC, anon and authenticated and grant EXECUTE to service_role in **local Postgres only**. Query `has_function_privilege` for all three app roles and require false, false, true respectively before issuance tests.

Load `tests/integration/phase2-assessment-fixtures.sql` locally. These six rows are synthetic registry-compatible identities and capability flags, not copies of the production question banks. Run `phase2-company-issuance.sql` against the same local database. Its test data rolls back.

Run the app on 127.0.0.1:3000 and supply only local API keys through the process environment. Set both Supabase URL variables to `http://127.0.0.1:54321` and `REPORT_EMAIL_LOCAL_TEST=1`. The test application uses SMTP on 127.0.0.1:54325. A separate Mailpit v1.22.3 container publishes SMTP 1025 and its HTTP API 8025 on loopback host ports 54325 and 54329. Start it with `docker start career-labs-phase2-mailpit` when it already exists. Run `node tests/integration/phase2-report-email.mjs` once the app is serving. It uses an example.invalid address and deletes its synthetic attempt and user after the test.

Operational audit observation: the approved schema export used Supabase's temporary `cli_login_postgres` authentication. Its temporary password expires through the managed role lifecycle. The catalog entry can persist. No production role cleanup was performed.

## Release and rollback gates

The email route sends only to a verified participant address. Links rely on existing report authorization, including the same-browser participant proof. Cross-device opening and manager delivery require a separately verified authorization flow. The per-account limit is process-local. Verify a shared throttle under the deployment topology before commercial release.

Use synthetic Mailpit checks and full assessment regressions before proposing a release. Record the deployed baseline, schema fingerprint and verified privileges. Obtain explicit approval before deployment. If email delivery needs to be disabled, restore the 503 containment handler and omit the delivery control. Keep the legacy report-data route closed. Neither application change requires a database rollback.
