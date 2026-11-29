import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import puppeteer from "puppeteer-core";
import { createClient } from "@supabase/supabase-js";

const api = "http://127.0.0.1:54321";
const origin = "http://localhost:3000";
assert.equal(process.env.SUPABASE_URL, api);
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, api);
assert.equal(process.env.ADMIN_ACTION_ACTOR_ID, "phase2-browser-fixture");
const db = createClient(api, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const key = randomUUID().replaceAll("-", "");
const rows = ["free", "paid"].map(kind => ({
  id: "factory_fixture_" + kind + "_" + key,
  slug: "factory-fixture-" + kind + "-" + key,
  status: "draft", type: kind === "free" ? "scan" : "mri",
  name_en: "Synthetic draft " + kind, name_ar: "تقييم اختباري",
  price: kind === "free" ? 0 : 100, num_questions: 1, timer_minutes: 5, competency_ids: ["synthetic"],
}));
const inserted = await db.from("assessments").insert(rows);
assert.equal(inserted.error, null);
let browser;
let userId;
const createdAttempts = [];
const createdTokens = [];
try {
  const email = key + "@example.invalid";
  const password = randomUUID();
  const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
  assert.equal(created.error, null);
  userId = created.data.user.id;
  const auth = createClient(api, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const signIn = await auth.auth.signInWithPassword({ email, password });
  assert.equal(signIn.error, null);
  const access = signIn.data.session.access_token;
  browser = await puppeteer.launch({ executablePath: process.env.PHASE2_BROWSER_PATH, headless: true });
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", request => {
    const url = new URL(request.url());
    if ([origin, api].includes(url.origin) || url.protocol === "data:") void request.continue();
    else void request.abort();
  });
  for (const row of rows) {
    const attemptId = randomUUID();
    const attempt = await db.from("quiz_attempts").insert({
      id: attemptId, user_id: userId, assessment_id: row.id, score: 1, total_questions: 1,
      answers: [], completed_at: new Date().toISOString(),
    });
    assert.equal(attempt.error, null);
    createdAttempts.push(attemptId);
    const tokenId = randomUUID();
    const token = randomUUID();
    const entitlement = await db.from("access_tokens").insert({
      id: tokenId, token_string: token, assessment_type: row.id, entitlement_type: "complimentary",
      recipient_email: email, remaining_uses: 1, is_used: false,
    });
    assert.equal(entitlement.error, null);
    createdTokens.push(tokenId);
    for (const suffix of ["", "/login", "/instructions", "/quiz", "/results", "/report", "/premium-report", "/premium-pdf"]) {
      const result = await page.goto(origin + "/" + row.slug + suffix + "?attemptId=" + attemptId, { waitUntil: "domcontentloaded" });
      // A streamed notFound() response can carry HTTP 200.
      const body = await page.$eval("body", el => el.innerText);
      assert.ok(result.status() === 404 || /not be found|not found|not available/i.test(body),
        "Draft exposed an entry surface at " + suffix);
    }
    const denied = await page.evaluate(async ({ access, token, slug, attemptId }) => {
      const headers = { Authorization: "Bearer " + access, "Content-Type": "application/json" };
      const start = await fetch("/api/start-assessment", {
        method: "POST", headers, body: JSON.stringify({ token, slug, fullName: "Synthetic Draft Owner" }),
      });
      const bind = await fetch("/api/report-access/bind", { method: "POST", headers, body: JSON.stringify({ attemptId }) });
      return { start: start.status, bind: bind.status };
    }, { access, token, slug: row.slug, attemptId });
    assert.deepEqual(denied, { start: 404, bind: 403 });
    const remaining = await db.from("access_tokens").select("remaining_uses,is_used").eq("id", tokenId).single();
    assert.deepEqual(remaining.data, { remaining_uses: 1, is_used: false });
    console.log("Unpublished draft browser routes, token start and report binding rejected synthetic " + row.type);
  }
} finally {
  if (browser) await browser.close();
  if (createdAttempts.length) assert.equal((await db.from("quiz_attempts").delete().in("id", createdAttempts)).error, null);
  if (createdTokens.length) assert.equal((await db.from("access_tokens").delete().in("id", createdTokens)).error, null);
  if (userId) assert.equal((await db.auth.admin.deleteUser(userId)).error, null);
  const result = await db.from("assessments").delete().in("id", rows.map(row => row.id));
  assert.equal(result.error, null);
}
