# New assessment publishing

1. Reserve a unique immutable assessment ID and canonical slug. Start at a new semantic version with status `draft`. Keep previous definition versions addressable by ID and version for historical attempts.
2. Define the assessment against `src/modules/assessment-definition/assessment-definition.ts`. Supply bilingual locale resources, RTL configuration, competency labels, capabilities, access policy, provider IDs, timing, randomization, scoring, pricing, and report configuration. Use `sme/sme-assessment-definition.ts` and `production/production-assessment-definitions.ts` as examples.
3. Validate the draft in a private `AssessmentRegistry`. Confirm duplicate IDs/versions and conflicting slugs are rejected and the draft does not appear in `listCurrent()` or `findCurrentBySlug()`. The free and fixed-price fixtures in `tests/assessment-definition-engine.test.mjs` exercise this gate.
4. In isolated Supabase, add synthetic `assessments` and `questions` rows. Verify their assessment ID, canonical slug, status, capability flags, question count, competency keys and weights against the definition. Leave any production data registration for the separately approved release. Database-backed routes need a separate active-status check because registry draft protection applies only to registry callers.
5. Trace provider compatibility before enabling access. The existing questions provider and `src/lib/actions.ts` scoring service are reusable candidates. Verify their inputs and outputs in both languages. Where report content or rendering requires an assessment-specific adapter, register it against the existing report engine contract and test the primary and PDF paths. Check for remaining variant checks in the dynamic assessment routes and administrative issuance actions.
6. Verify manual distribution separately from automated payment. For a free assessment use a synthetic administrator-issued complimentary link. For a paid assessment configure a paid individual price and explicit individual eligibility, then use Offline Paid with a synthetic invoice reference. Verify preview and confirmation, email binding, expiry and single use, authorized start, question delivery, submission, scoring and the expected report for each permitted and prohibited actor. Keep both fixtures unpublished; a private registry test or an isolated active database row alone does not prove this lifecycle. Registry pricing alone establishes no payment fulfillment.
7. Pass the bilingual journey, report visibility, credit, legacy-report and draft publication regressions in the isolated stack. Review the proposed database changes and previous-version compatibility. Publish the registry definition and activate its database registration only in the approved release.
8. Preserve the prior deployment and existing definition versions. If publication fails, pause new issuance or acquisition for the new assessment, retain attempts and entitlements, and restore the previous compatible deployment under the approved rollback plan.

Status: registry-level draft, pricing, bilingual and collision checks are automated. Full new-assessment execution and simulated external payment fulfillment remain release gates.

## Administration access matrix

This records the current Assessment Access Center rules and isolated database flags, not a change to historical customer access. The company option requires both corporate availability and a manager dashboard; a database complimentary flag alone is not enough for a named link.

| Assessment | Named administrator access | Governed company wizard |
| --- | --- | --- |
| Outdoor Sales Scan | Free named link | Free company Scan |
| Sales Manager Leadership Scan | Not enabled | Free company Scan |
| Advanced Outdoor Sales MRI | Direct named access not enabled | Paid or complimentary company credits |
| Advanced Sales Manager MRI | Direct named access not enabled | Not exposed: manager dashboard capability is disabled |
| Client Acquisition Standard | Direct named access not enabled | Not exposed: manager dashboard capability is disabled |
| SME Business Health MRI | Complimentary named link; definition is priced as free | Not exposed: corporate and manager capabilities are disabled |

The individual action no longer has a Scan-only paid issuance gate. For a future published paid definition, explicitly enable individual access in the registry and database, then verify the governed issuance and redemption paths. There is no existing registry definition configured for both paid pricing and named individual access. Do not relabel SME as paid or enable direct access or a manager dashboard for another existing assessment without an explicit product decision and a verified journey.

For offline company payment recording, choose Offline Paid and enter the invoice or receipt in Commercial Reference. This records the operator's reference against issuance; it is not payment processing or reconciliation. Complimentary credits use Complimentary and a separate approval reference. For credit administration, use add/remove for balance changes and restore for a specific consumed attempt; retain the audit and transaction history. The add/remove migration must be verified before release. If an environment already recorded the defective migration, use a separately reviewed corrective migration rather than assuming a file edit will replay.

## Separate administrative issuance policy

The isolated candidate wires `administrative-eligibility.ts` into the catalog and both issuance actions. The two Scans are free and the four MRIs support paid and complimentary administration, regardless of public price. The named-issuance RPC migration independently enforces eligible IDs, funding and report visibility; standalone named links permit Participant only or Administrator only. This supersedes the previous access matrix for the isolated candidate. A new assessment is not enabled just by changing price, status or public access flags.

For the current implementation, a future assessment needs a canonical versioned registry definition, explicit administrative registration and matching named-issuance database authorization. Do not publish this candidate on the strength of registration checks alone. Test the private draft journey from actual administrative grant to scoring and authorized report, and confirm that public discovery and anonymous entry remain unavailable. The draft lifecycle is still an open verification gate: the existing wizard resolves current published definitions and the database issuance RPC requires an active assessment row. A supported non-public draft delivery path must distinguish publishing from internal testing rather than weakening either check.

SME's original definition in `f44ac98` declares a zero-AED individual price and participant-only report adapter. The later governed-access alignment changed individual database eligibility, not the definition's pricing. The generic dashboard now accepts active governed SME company access and uses the wallet credit model rather than the public price; report access still passes through shared attempt authorization. Verify the rendered manager report and PDF in the browser before release; the dashboard unit test verifies routing and balances, not rendering parity.

## Commercial payment mapping

Record the provider, exact subscribed event types, successful-payment predicate, permitted payment-link or price IDs, assessment ID and version, locale, currency, amount, entitlement shape, entry URL, and report visibility. Keep environment-specific IDs and secrets in the integration configuration. Resolve the mapping server-side from a verified event.

Define a stable purchase key across retries and equivalent notifications. Verify that unpaid or unrelated events cause no writes, duplicates return the original fulfillment, and the account, entitlement, and credit ledger commit atomically. Email delivery should retry independently against the same issued entitlement. Exercise failures before and after each persistence and delivery boundary. Document refund and revocation handling before publication.

The current Outdoor Sales MRI individual sale in Make scenario 6160003 provisions a one-credit company, a company-backed legacy token, and an allocation ledger entry before email. Both language branches use the same entry path and the exported links do not carry a locale parameter. The scenario export does not establish its Stripe subscription or success predicate. The local fixture verified both mappings and redemption and reproduced the billing-email uniqueness failure on replay and retry after a partial account insert. Preserve existing links and token semantics.

The governed company issuance RPC is a candidate for atomic provisioning and request-level idempotency. It introduces policy and manager-token semantics and has company identity checks. A switch requires legacy buyer report access, repeat purchase handling, and replay compatibility tests. The direct individual RPC changes entitlement shape and requires the assessment's individual capability. Neither RPC verifies Stripe events or provides email retry by itself.
