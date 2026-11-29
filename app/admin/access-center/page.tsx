import type { Metadata } from "next";
import { AssessmentAccessCenter } from "@/components/admin/assessment-access-center";
import { assessmentRegistry } from "@/modules/assessment-definition";
import type { AssessmentAccessCatalogItem } from "@/modules/assessment-access-center";
import { getSupabaseAdmin } from "@/lib/offline-company";
import { administrativeEligibility } from "@/modules/assessment-access-center/administrative-eligibility";

export const metadata: Metadata = {
  title: "Assessment Access Center | Career Labs AI",
  robots: { index: false, follow: false },
};

export default async function AssessmentAccessCenterPage() {
  const assessments: AssessmentAccessCatalogItem[] = assessmentRegistry.listCurrent().map((definition) => {
    const eligibility = administrativeEligibility(definition);
    return ({
    id: definition.metadata.id,
    version: definition.metadata.version,
    name: definition.metadata.name,
    slug: definition.metadata.slug,
    languages: [...definition.localization.supportedLocales],
    individualAvailable: eligibility.individual,
    companyAvailable: eligibility.company,
    companyIssuanceAvailable: eligibility.company,
    complimentaryAvailable: eligibility.complimentary,
    });
  });
  const database = getSupabaseAdmin();
  const { data: companies } = database
    ? await database
      .from("companies")
      .select("id, name, billing_email, manager_name, package_size, credits_balance")
      .order("name")
      .limit(500)
    : { data: [] };
  return <AssessmentAccessCenter assessments={assessments} companies={companies || []} />;
}
