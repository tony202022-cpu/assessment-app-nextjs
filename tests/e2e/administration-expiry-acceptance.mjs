import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import puppeteer from "puppeteer-core";
import { createClient } from "@supabase/supabase-js";
const api = "http://127.0.0.1:54321";
assert.equal(process.env.SUPABASE_URL, api);
assert.equal(process.env.ADMIN_ACTION_ACTOR_ID, "phase2-browser-fixture");
const admin = createClient(api, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const auth = createClient(api, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
const id = randomUUID();
const email = id + "@example.invalid";
const password = randomUUID();
const user = await admin.auth.admin.createUser({ email, password, email_confirm: true });
assert.equal(user.error, null);
let browser;
try {
  const session = await auth.auth.signInWithPassword({ email, password });
  assert.equal(session.error, null);
  const grant = await admin.rpc("issue_individual_assessment_access_admin_action", {
    p_request_id: id, p_assessment_id: "sme_business_health_mri", p_assessment_version: "1.0.0",
    p_participant_name: "Synthetic Expiry Participant", p_participant_email: email,
    p_funding_type: "complimentary", p_issuance_type: "complimentary", p_report_visibility: "participant-only",
    p_language_mode: "participant-choice", p_expires_at: new Date(Date.now() + 86400000).toISOString(),
    p_reason: "Synthetic expiry acceptance", p_administrator_id: "phase2-browser-fixture", p_administrator_role: "admin",
  }).single();
  assert.equal(grant.error, null);
  const expired = await admin.from("access_tokens").update({ expires_at: new Date(Date.now() - 86400000).toISOString() })
    .eq("id", grant.data.token_id);
  assert.equal(expired.error, null);
  browser = await puppeteer.launch({ executablePath: process.env.PHASE2_BROWSER_PATH, headless: true });
  const page = await browser.newPage();
  await page.goto("http://localhost:3000/api/health");
  const result = await page.evaluate(async (access, token) => {
    const response = await fetch("/api/start-assessment", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + access },
      body: JSON.stringify({ slug: "sme-business-health-mri", token, fullName: "Synthetic Expiry Participant" }),
    });
    return { status: response.status, body: await response.json() };
  }, session.data.session.access_token, grant.data.token_value);
  assert.equal(result.status, 400);
  assert.match(result.body.error, /expir/i);
  const token = await admin.from("access_tokens").select("is_used,remaining_uses").eq("id", grant.data.token_id).single();
  assert.deepEqual(token.data, { is_used: false, remaining_uses: 1 });
  const attempts = await admin.from("quiz_attempts").select("id", { count: "exact", head: true }).eq("access_token_id", grant.data.token_id);
  assert.equal(attempts.error, null);
  assert.equal(attempts.count, 0);
  console.log("Browser start rejected expired synthetic entitlement without consuming it or creating an attempt.");
} finally {
  if (browser) await browser.close();
  assert.equal((await admin.auth.admin.deleteUser(user.data.user.id)).error, null);
}
