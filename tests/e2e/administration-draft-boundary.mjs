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
try {
  browser = await puppeteer.launch({ executablePath: process.env.PHASE2_BROWSER_PATH, headless: true });
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", request => {
    const url = new URL(request.url());
    if ([origin, api].includes(url.origin) || url.protocol === "data:") void request.continue();
    else void request.abort();
  });
  for (const row of rows) {
    for (const suffix of ["", "/login", "/instructions", "/quiz"]) {
      const result = await page.goto(origin + "/" + row.slug + suffix, { waitUntil: "domcontentloaded" });
      // A streamed notFound() response can carry HTTP 200.
      const body = await page.$eval("body", el => el.innerText);
      assert.ok(result.status() === 404 || /not be found|not found|not available/i.test(body),
        "Draft exposed an entry surface at " + suffix);
    }
    console.log("Unpublished draft entry routes rejected synthetic " + row.type);
  }
} finally {
  if (browser) await browser.close();
  const result = await db.from("assessments").delete().in("id", rows.map(row => row.id));
  assert.equal(result.error, null);
}
