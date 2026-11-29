import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import puppeteer from "puppeteer-core";
import { createClient } from "@supabase/supabase-js";

const origin = "http://localhost:3000";
const api = "http://127.0.0.1:54321";
assert.equal(process.env.SUPABASE_URL, api);
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, api);
assert.equal(process.env.ADMIN_ACTION_ACTOR_ID, "phase2-browser-fixture");
const db = createClient(api, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const auth = createClient(api, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
const email = randomUUID() + "@example.invalid";
const password = randomUUID();
const user = await db.auth.admin.createUser({ email, password, email_confirm: true });
assert.equal(user.error, null);
const session = await auth.auth.signInWithPassword({ email, password });
assert.equal(session.error, null);
const browser = await puppeteer.launch({ executablePath: process.env.PHASE2_BROWSER_PATH, headless: true });
const makePage = async () => {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setRequestInterception(true);
  page.on("request", request => {
    const url = new URL(request.url());
    if ([origin, api].includes(url.origin) || url.protocol === "data:") void request.continue();
    else void request.abort();
  });
  return page;
};
try {
  const participant = await makePage();
  const manager = await makePage();
  const administrator = await makePage();
  const anonymous = await makePage();
  const login = await fetch(origin + "/api/admin/offline-company/session", {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ secret: process.env.ADMIN_ACTIVATION_SECRET }),
  });
  assert.equal(login.status, 200);
  const [cookie] = login.headers.get("set-cookie").split(";");
  const split = cookie.indexOf("=");
  await administrator.setCookie({ url: origin, name: cookie.slice(0, split), value: cookie.slice(split + 1) });
  await participant.goto(origin + "/api/health");
  const check = async (page, path, expected, role) => {
    await page.goto(origin + path, { waitUntil: "domcontentloaded" });
    assert.equal(Boolean(await page.$('[data-authorized-report="true"]')), expected, role);
  };
  for (const [visibility, ownerAllowed, managerAllowed] of [
    ["participant-only", true, false], ["manager-only", false, true],
    ["participant-and-manager", true, true], ["admin-only", false, false],
  ]) {
    const fixture = randomUUID();
    const grant = await db.rpc("issue_company_assessment_access_admin_action", {
      p_request_id: fixture, p_existing_company_id: null, p_assessment_definition_id: "sme_business_health_mri",
      p_assessment_definition_version: "1.0.0", p_company_name: "Synthetic visibility " + fixture,
      p_manager_name: "Synthetic Manager", p_manager_email: fixture + "@example.invalid", p_credits: 1,
      p_report_visibility: visibility, p_commercial_reference: "Synthetic browser acceptance",
      p_issuance_type: "offline-paid", p_language_mode: "participant-choice", p_expires_at: null,
      p_administrator_id: "phase2-browser-fixture", p_administrator_role: "admin",
    }).single();
    assert.equal(grant.error, null);
    const started = await db.rpc("start_assessment_with_credit", {
      p_token: grant.data.employee_token, p_assessment_slug: "sme-business-health-mri", p_lang: "en",
      p_full_name: "Synthetic Visibility Participant", p_participant_company: "", p_user_email: email, p_user_id: user.data.user.id,
    }).single();
    assert.equal(started.error, null);
    const attemptId = started.data.attempt_id;
    const adminPath = origin + "/admin/participants/" + attemptId;
    await administrator.goto(adminPath);
    assert.match(await administrator.$eval("body", el => el.innerText), /Not Started/i);
    const completed = await db.from("quiz_attempts").update({
      completed_at: new Date().toISOString(), score: 1, total_percentage: 100,
    }).eq("id", attemptId);
    assert.equal(completed.error, null);
    await administrator.reload();
    const detail = await administrator.$eval("body", el => el.innerText);
    assert.match(detail, /Assessment Completed/i);
    assert.match(detail, /Synthetic Visibility Participant/);
    const bind = await participant.evaluate(async ({ jwt, attemptId }) => {
      const result = await fetch("/api/report-access/bind", {
        method: "POST", headers: { Authorization: "Bearer " + jwt, "Content-Type": "application/json" },
        body: JSON.stringify({ attemptId }),
      });
      return result.status;
    }, { jwt: session.data.session.access_token, attemptId });
    assert.equal(bind, 200);
    const path = "/sme-business-health-mri/report?attemptId=" + attemptId;
    await check(participant, path, ownerAllowed, visibility + " participant");
    await check(manager, path + "&managerToken=" + encodeURIComponent(grant.data.manager_token), managerAllowed, visibility + " manager");
    await check(anonymous, path + "&managerToken=" + fixture, false, visibility + " wrong manager");
    await check(anonymous, path, false, visibility + " anonymous");
    await check(administrator, path, true, visibility + " administrator");
    console.log("Browser role matrix and administrative attempt status passed:", visibility);
  }
} finally {
  await browser.close();
}
