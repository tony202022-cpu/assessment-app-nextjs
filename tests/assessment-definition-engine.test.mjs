import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

const moduleRoot = path.resolve(new URL("../src/modules/assessment-definition/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const cache = new Map();

function loadTypeScript(file) {
  const resolved = path.resolve(moduleRoot, file.endsWith(".ts") ? file : `${file}.ts`);
  if (cache.has(resolved)) return cache.get(resolved).exports;
  const source = readFileSync(resolved, "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
  const module = { exports: {} };
  cache.set(resolved, module);
  const localRequire = (request) => {
    if (!request.startsWith(".")) throw new Error(`Unexpected runtime dependency: ${request}`);
    return loadTypeScript(path.relative(moduleRoot, path.resolve(path.dirname(resolved), request)).replaceAll("\\", "/"));
  };
  new Function("require", "module", "exports", output)(localRequire, module, module.exports);
  return module.exports;
}

const { AssessmentLoader, AssessmentDefinitionValidationError } = loadTypeScript("assessment-loader");
const { AssessmentRegistry, assessmentRegistry } = loadTypeScript("assessment-registry");
const { administrativeEligibility } = loadTypeScript("../assessment-access-center/administrative-eligibility");

test("unified administrative catalog offers four premium issuance modes and keeps Scans free", () => {
  const offerings = assessmentRegistry.listCurrent().map(entry => administrativeEligibility(entry));
  assert.deepEqual(offerings.filter(entry => entry.funding === "premium"),
    Array.from({ length: 4 }, () => ({ funding: "premium", individual: true, company: true, complimentary: true })));
  assert.deepEqual(offerings.filter(entry => entry.funding === "free"),
    Array.from({ length: 2 }, () => ({ funding: "free", individual: true, company: true, complimentary: true })));
  const legacyRoute = readFileSync(new URL("../app/admin/complimentary/page.tsx", import.meta.url), "utf8");
  assert.match(legacyRoute, /redirect\("\/admin\/access-center"\)/);
  assert.doesNotMatch(legacyRoute, /listComplimentaryAssessments|ComplimentaryHome/);
});

function definition(overrides = {}) {
  const base = {
    metadata: { id: "test_capability_assessment", version: "1.0.0", name: "Test Capability Assessment", slug: "test-capability-assessment", status: "draft", type: "diagnostic", owner: "architecture-tests", theme: { id: "test-theme", version: "1.0.0" }, icons: { primary: "test-icon" } },
    capabilities: { individualAvailability: true, corporateAvailability: false, managerDashboard: false, participantReport: true, managerReport: false, executiveReport: false, timed: true, bilingual: true, complimentaryAccess: false, developerTesting: false },
    audience: { primary: "professional", supported: ["professional"] },
    accessPolicy: { channels: ["authenticated"], authenticationRequired: true, individualEnabled: true, corporateEnabled: false, managerAccessEnabled: false, entitlementPolicies: [] },
    localization: { defaultLocale: "en", supportedLocales: ["en", "ar"], requiredResourceKeys: ["start"], locales: { en: { locale: "en", direction: "ltr", displayName: "Test", resources: { start: "Start" } }, ar: { locale: "ar", direction: "rtl", displayName: "اختبار", resources: { start: "ابدأ" } } } },
    competencyModel: { id: "test-competencies", version: "1.0.0", competencies: [{ id: "communication", order: 1, label: { en: "Communication", ar: "التواصل" }, reportKey: "communication" }] },
    questionSource: { providerId: "test-questions", version: "1.0.0", kind: "versioned-content", questionCount: 10, timeLimitMinutes: 20, randomization: "questions-and-options" },
    scoringStrategy: { providerId: "test-scoring", strategyId: "deterministic-test", version: "1.0.0", mode: "deterministic" },
    report: { providerId: "test-report", version: "1.0.0", definitionId: "test-report-definition", supportedAudiences: ["participant"] },
    pricing: { model: "free" },
    features: { ninetyDayPlan: false, dailySchedule: false, strengthsAndWeaknesses: true, recommendations: true, charts: true, managerSections: false, executiveSections: false, pdfExport: false, docxExport: false, emailDelivery: false, aiModules: [] },
  };
  return { ...base, ...overrides };
}

test("production assessment registry contains every supported production assessment", () => {
  assert.deepEqual(
    assessmentRegistry.listCurrent().map((entry) => entry.metadata.id).sort(),
    [
      "lawyer_client_conversion_mri",
      "outdoor_sales_mri",
      "outdoor_sales_scan",
      "sales_manager_mri",
      "sales_manager_scan",
      "sme_business_health_mri",
    ],
  );
  assert.ok(assessmentRegistry.listCurrent().every((entry) => entry.metadata.status === "published"));
});

test("production assessment capabilities preserve the approved paid, company, and free-Scan eligibility matrix", () => {
  const eligibility = Object.fromEntries(
    assessmentRegistry.listCurrent().map((entry) => [entry.metadata.id, {
      individual: entry.capabilities.individualAvailability,
      company: entry.capabilities.corporateAvailability,
      complimentary: entry.capabilities.complimentaryAccess,
    }]),
  );
  assert.deepEqual(eligibility, {
    outdoor_sales_scan: { individual: true, company: true, complimentary: true },
    outdoor_sales_mri: { individual: false, company: true, complimentary: false },
    sales_manager_mri: { individual: false, company: true, complimentary: false },
    sales_manager_scan: { individual: false, company: true, complimentary: false },
    lawyer_client_conversion_mri: { individual: false, company: true, complimentary: false },
    sme_business_health_mri: { individual: true, company: false, complimentary: true },
  });
  const sme = assessmentRegistry.listCurrent().find((entry) => entry.metadata.id === "sme_business_health_mri");
  assert.ok(sme.accessPolicy.entitlementPolicies.some((policy) => policy.type === "complimentary" && policy.enabled && policy.usage === "single-use" && policy.maximumUses === 1));
  const outdoorScan = assessmentRegistry.listCurrent().find((entry) => entry.metadata.id === "outdoor_sales_scan");
  assert.equal(outdoorScan.pricing.model, "free");
  assert.equal(outdoorScan.capabilities.complimentaryAccess, true);
});

test("free and paid bilingual drafts coexist with current products in a private registry", () => {
  const baseline = assessmentRegistry.listCurrent();
  const registry = new AssessmentRegistry(baseline);
  const free = definition();
  const paid = definition({
    metadata: { ...free.metadata, id: "test_paid_assessment", slug: "test-paid-assessment" },
    pricing: { model: "fixed", individual: { currency: "AUD", amountMinor: 1000 } },
  });
  for (const draft of [free, paid]) {
    registry.register(draft);
    const { id, version, slug } = draft.metadata;
    assert.equal(registry.require(id, version).localization.locales.ar.direction, "rtl");
    assert.equal(registry.findCurrentBySlug(slug), undefined);
  }
  assert.deepEqual(registry.listCurrent(), baseline);
  assert.throws(() => registry.register({
    ...paid, metadata: { ...paid.metadata, id: "test_slug_collision", slug: free.metadata.slug },
  }), /Duplicate assessment slug/);
  assert.equal(registry.require(baseline[0].metadata.id, baseline[0].metadata.version).metadata.slug, baseline[0].metadata.slug);
});

test("loader accepts and freezes a complete canonical definition", () => {
  const loaded = new AssessmentLoader().load(definition());
  assert.equal(loaded.metadata.slug, "test-capability-assessment");
  assert.equal(Object.isFrozen(loaded), true);
  assert.equal(Object.isFrozen(loaded.metadata), true);
});

test("loader rejects invalid versions and incomplete localization", () => {
  const invalid = definition();
  invalid.metadata.version = "v1";
  delete invalid.localization.locales.ar.resources.start;
  assert.throws(() => new AssessmentLoader().load(invalid), (error) => {
    assert.ok(error instanceof AssessmentDefinitionValidationError);
    assert.ok(error.issues.some((entry) => entry.code === "VERSION_INVALID"));
    assert.ok(error.issues.some((entry) => entry.code === "LOCALIZATION_INCOMPLETE"));
    return true;
  });
});

test("loader rejects incompatible manager features", () => {
  const invalid = definition({ features: { ...definition().features, managerSections: true } });
  assert.throws(() => new AssessmentLoader().load(invalid), (error) => error.issues.some((entry) => entry.code === "FEATURE_INCOMPATIBLE"));
});

test("registry rejects duplicate IDs and slugs while supporting versions", () => {
  const registry = new AssessmentRegistry([definition()]);
  assert.throws(() => registry.register(definition()), /Duplicate assessment ID and version/);
  const secondId = definition({ metadata: { ...definition().metadata, id: "another_assessment" } });
  assert.throws(() => registry.register(secondId), /Duplicate assessment slug/);
  const versionTwo = definition({ metadata: { ...definition().metadata, version: "2.0.0", status: "published" }, competencyModel: { ...definition().competencyModel, version: "2.0.0" }, questionSource: { ...definition().questionSource, version: "2.0.0" }, scoringStrategy: { ...definition().scoringStrategy, version: "2.0.0" }, report: { ...definition().report, version: "2.0.0" } });
  registry.register(versionTwo);
  assert.equal(registry.require("test_capability_assessment", "2.0.0").metadata.version, "2.0.0");
  assert.equal(registry.getCurrent("test_capability_assessment")?.metadata.version, "2.0.0");
  assert.equal(registry.findCurrentBySlug("test-capability-assessment")?.metadata.version, "2.0.0");
  assert.deepEqual(registry.listCurrent().map((entry) => entry.metadata.id), ["test_capability_assessment"]);
});

test("current-version selection ignores draft versions and prefers a release over its prerelease", () => {
  const registry = new AssessmentRegistry();
  const publishedOne = definition({ metadata: { ...definition().metadata, status: "published" } });
  const prerelease = definition({
    metadata: { ...definition().metadata, version: "2.0.0-rc.1", status: "published" },
    competencyModel: { ...definition().competencyModel, version: "2.0.0-rc.1" },
    questionSource: { ...definition().questionSource, version: "2.0.0-rc.1" },
    scoringStrategy: { ...definition().scoringStrategy, version: "2.0.0-rc.1" },
    report: { ...definition().report, version: "2.0.0-rc.1" },
  });
  const release = definition({
    metadata: { ...definition().metadata, version: "2.0.0", status: "published" },
    competencyModel: { ...definition().competencyModel, version: "2.0.0" },
    questionSource: { ...definition().questionSource, version: "2.0.0" },
    scoringStrategy: { ...definition().scoringStrategy, version: "2.0.0" },
    report: { ...definition().report, version: "2.0.0" },
  });
  const futureDraft = definition({
    metadata: { ...definition().metadata, version: "3.0.0", status: "draft" },
    competencyModel: { ...definition().competencyModel, version: "3.0.0" },
    questionSource: { ...definition().questionSource, version: "3.0.0" },
    scoringStrategy: { ...definition().scoringStrategy, version: "3.0.0" },
    report: { ...definition().report, version: "3.0.0" },
  });
  registry.register(publishedOne).register(prerelease).register(release).register(futureDraft);
  assert.equal(registry.getCurrent("test_capability_assessment")?.metadata.version, "2.0.0");
});

test("production definitions validate without data access or scoring implementation", () => {
  for (const definition of assessmentRegistry.list()) {
    assert.equal(new AssessmentLoader().validate(definition).length, 0);
  }
  const sourceFiles = readdirSync(moduleRoot, { recursive: true })
    .filter((name) => String(name).endsWith(".ts"))
    .map((name) => readFileSync(path.join(moduleRoot, String(name)), "utf8"))
    .join("\n");
  const source = sourceFiles;
  assert.doesNotMatch(source, /@supabase|\.from\(["']|\.rpc\(["']|fetch\(/);
  assert.doesNotMatch(source, /calculateScore|total_percentage\s*[+*/-]/i);
});
