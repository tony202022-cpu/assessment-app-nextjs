import type { AssessmentDefinition } from "@/modules/assessment-definition";

const freeScans = new Set(["outdoor_sales_scan", "sales_manager_scan"]);
const premiumMris = new Set([
  "outdoor_sales_mri", "sales_manager_mri", "lawyer_client_conversion_mri", "sme_business_health_mri",
]);

export function isAdministrativeFreeScan(id: string) {
  return freeScans.has(id);
}

export function administrativeEligibility(definition: Readonly<AssessmentDefinition>) {
  if (premiumMris.has(definition.metadata.id) || freeScans.has(definition.metadata.id)) {
    return {
      individual: true, complimentary: true, company: true,
      funding: freeScans.has(definition.metadata.id) ? "free" as const : "premium" as const,
    };
  }
  const registration = definition.administrativeDelivery;
  if (registration?.adapter === "shared-database-v1" &&
      definition.questionSource.providerId === "legacy.supabase.questions" &&
      definition.scoringStrategy.providerId === "legacy.actions.submitQuiz" &&
      (registration.funding === "free" || registration.funding === "premium")) {
    return {
      individual: registration.individual === true,
      complimentary: registration.complimentary === true,
      // Neutral-wallet corporate delivery currently exists only for the two Scans.
      company: registration.company === true && registration.funding === "premium",
      funding: registration.funding,
    };
  }
  // New definitions must opt into this policy explicitly rather than inheriting
  // administrative sales permission from a public price or checkout setting.
  return { individual: false, complimentary: false, company: false, funding: null };
}

export function individualReportVisibilityAllowed(value: string) {
  return value === "participant-only" || value === "admin-only";
}
