import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";
import { createClient } from "@supabase/supabase-js";

const origin = "http://localhost:3000";
const local = "http://127.0.0.1:54321";
assert.equal(process.env.SUPABASE_URL, local);
const db = createClient(local, process.env.SUPABASE_SERVICE_ROLE_KEY);
const attempt = await db.from("quiz_attempts").select("id,company_id")
  .like("user_email", "company-%@example.invalid").not("completed_at", "is", null)
  .order("completed_at", { ascending: false }).limit(1).single();
assert.equal(attempt.error, null);
const company = await db.from("companies").select("manager_token").eq("id", attempt.data.company_id).single();
assert.equal(company.error, null);
const browser = await puppeteer.launch({ executablePath: process.env.PHASE2_BROWSER_PATH, headless: true });
try {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin === origin || url.protocol === "data:") void request.continue();
    else void request.abort();
  });
  for (const path of [
    `/reports/pdf/mri/${attempt.data.id}`,
    `/reports/pdf/${attempt.data.id}-BACKUP`,
  ]) {
    const denied = await page.goto(origin + path);
    assert.equal(denied.status(), 404);
    const allowed = await page.goto(`${origin}${path}?managerToken=${encodeURIComponent(company.data.manager_token)}`);
    assert.equal(allowed.status(), 200, path.includes("/mri/") ? "MRI print" : "Backup print");
    assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /Report not found|Missing assessment_id/);
    assert.equal(Buffer.from(await page.pdf()).subarray(0, 5).toString(), "%PDF-");
    console.log(path.includes("/mri/") ? "MRI print: denied and authorized cases passed." :
      "Backup print: denied and authorized cases passed.");
  }
} finally {
  await browser.close();
}
