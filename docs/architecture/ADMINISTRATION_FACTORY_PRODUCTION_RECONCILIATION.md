# Production reconciliation — Administration Factory

Approved app baseline: `ca2b95245e47b0cfa4b1d1796b4659f1420ad950`. The release follow-up adds only the scoped attempt authorization database guard and its release/test files. Target: `nktudlclsxorfcdifvsm`. Evidence: owner's read-only catalog export, Postgres 17.6. No migration ledger exists. Do not create or repair it, and do not use a bulk migration push.

| Candidate migration | Decision from installed schema |
| --- | --- |
| `20260923010000_full_credit_management.sql` | Install the new 8-argument UUID-request overload. Production has only the older 7-argument text-request overload. These coexist and the candidate uses the explicit named `p_internal_note` argument. Leave the old overload and grants alone. |
| `20261129010626_report_email_throttle.sql` | Apply. Both the table and RPC are absent; `auth.users.id` is UUID. |
| `20261129061427_administrative_individual_eligibility.sql` | Skip as superseded, not already installed. The next migration carries forward the same RPC signature, return shape, and final restrictions without an intermediate replacement. |
| `20261129082349_registered_administrative_delivery.sql` | Apply. The table is absent, all six assessments are active, and the existing named-issuance signature and return shape are compatible. The script checks the prior RPC fingerprint before replacing it. |

Do not replay the restore-credit, offline activation, company issuance, or start/credit prerequisites. Required signatures (including the 15-argument existing-company overload), entitlement and audit fields, and policy constraints are present. The reviewed RPCs are invocable by `service_role`, not `PUBLIC`, `anon`, or `authenticated`. This bundle installs no payment code and changes no existing customer rows.

## Security review and release gate

1. **Confirmed catalog write exposure.** `public.assessments` has RLS disabled and table-level write privileges for both browser roles. The proposed apply SQL revokes only catalog mutation privileges from browser roles and retains public reads and service-role privileges. Confirm no authorized external workflow relies on browser-role catalog writes; no such writer was found in the candidate application. Rollback does not reopen the exposure.
2. **Report-policy integrity correction.** Production's ownership RLS does not protect attempt authorization columns. The new `20261129101359_protect_attempt_authorization_metadata.sql` installs an invoker trigger that prevents browser roles from attaching a governing policy, company, token or developer-test flag on insert or changing those fields (or attempt owner/assessment) on update. It leaves RLS, ordinary client progress, default free entry, data and server writes intact. The browser roles cannot invoke the trigger function directly. The consolidated script now includes this change and verifies that the trigger is enabled.

## Execution and rollback

- `ADMINISTRATION_FACTORY_PRODUCTION_APPLY.sql` combines the three necessary candidate migrations and the authorization trigger in one transaction, adds catalog grant hardening, checks expected pre-state and asserts registrations, grants and trigger state before commit. An unexpected object or grant fails closed.
- `ADMINISTRATION_FACTORY_PRODUCTION_VERIFY.sql` is a read-only post-apply assertion set.
- `ADMINISTRATION_FACTORY_PRODUCTION_ROLLBACK.sql` restores the exact exported prior named RPC definition and verifies its fingerprint and grants. The additive credit overload, registration and throttle tables and their data remain in place. Catalog hardening and the authorization trigger are deliberately retained.

The scripts were rehearsed on isolated PostgreSQL via a rollback-only transaction, with locally staged pre-release object state and grants aligned from the evidence. This verifies SQL syntax, catalog checks, and restoration of the original named RPC fingerprint; it is not a production execution.

For the original GitHub-to-Vercel flow:

1. From the original repository verify the release branch SHA, current remote `main`, and the Vercel Git project's non-production Preview configuration. Ensure the Preview and any preview email transport are isolated from production before a push.
2. Review the three SQL files; reconcile and apply the matching schema changes in existing staging first, then push only the non-production ref: `git push origin refs/heads/codex/administration-factory-release:refs/heads/codex/administration-factory-release`. Do not merge or push to `main`. Confirm the generated Preview SHA and staging project `gqxioyjyssrahwctqfgf`; verify issuance, report denials and hosted Arabic PDF.
3. Record the current production deployment ID for rollback. Obtain final coordinated approval of the SQL and release SHA. Run the complete apply SQL once on `nktudlclsxorfcdifvsm`, then verify. Do not merge on a failed or partial result.
4. Merge the reviewed GitHub PR to `main` only after verification and approval; let the existing Git integration deploy it. Verify deployed source and domain, smoke test the official Administration Center and inspect scoped runtime errors.
5. In a rollback, pause administrative issuance, restore the prior Vercel deployment first, then restore the prior named RPC only if needed. Preserve all paid and complimentary grants, customers, assessment attempts, and audit history.
