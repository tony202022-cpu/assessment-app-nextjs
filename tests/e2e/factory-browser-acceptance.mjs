import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import puppeteer from "puppeteer-core";
import { createClient } from "@supabase/supabase-js";
const origin = "http://localhost:3000";
const api = "http://127.0.0.1:54321";
assert.equal(process.env.FACTORY_E2E_LOCAL, "1");
assert.equal(process.env.SUPABASE_URL, api);
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, api);
assert.equal(process.env.ADMIN_ACTION_ACTOR_ID, "phase2-browser-fixture");
const db = createClient(api, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const browser = await puppeteer.launch({ executablePath: process.env.PHASE2_BROWSER_PATH, headless: true });
const seeded = [];
function checked(result) {
  assert.equal(result.error, null);
  return result.data;
}
async function makePage() {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setRequestInterception(true);
  page.on("request", request => {
    const url = new URL(request.url());
    if ([origin, api].includes(url.origin) || url.protocol === "data:") void request.continue();
    else void request.abort();
  });
  return page;
}
async function click(page, selector, text) {
  const node = await page.waitForFunction((sel, text) =>
    [...document.querySelectorAll(sel)].find(el => el.innerText.trim().includes(text) && el.getClientRects().length && !el.disabled),
  { timeout: 30000 }, selector, text);
  await node.asElement().click();
}
try {
  const login = await fetch(origin + "/api/admin/offline-company/session", {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ secret: process.env.ADMIN_ACTIVATION_SECRET }),
  });
  assert.equal(login.status, 200);
  const [cookie] = login.headers.get("set-cookie").split(";");
  const index = cookie.indexOf("=");
  const admin = await makePage();
  await admin.setCookie({ url: origin, name: cookie.slice(0, index), value: cookie.slice(index + 1) });
  for (const kind of ["free", "paid"].filter(kind => !process.env.FACTORY_E2E_KIND || kind === process.env.FACTORY_E2E_KIND)) {
    const id = "factory_fixture_" + kind;
    const slug = "factory-fixture-" + kind;
    const name = "Factory Fixture " + kind;
    const email = randomUUID() + "@example.invalid";
    const password = randomUUID();
    const competency = ["synthetic_alpha", "synthetic_beta"];
    // Only a fresh ID or a previously withdrawn fixture can be activated.
    const old = checked(await db.from("assessments").select("status,name_en").eq("id", id).maybeSingle());
    if (old) assert.deepEqual(old, { status: "draft", name_en: name });
    checked(await db.from("assessments").upsert({ id, slug, name_en: name, name_ar: "تقييم تجريبي",
      type: kind === "free" ? "scan" : "mri", status: "active", price: kind === "free" ? 0 : 1,
      timer_minutes: 5, num_questions: 6, competency_ids: competency }));
    seeded.push(id);
    checked(await db.from("assessment_admin_delivery").upsert({
      assessment_id: id, definition_version: "1.0.0", named_enabled: true, complimentary_enabled: true,
      funding: kind === "free" ? "free" : "premium",
    }));
    const questions = await db.from("questions").select("id", { count: "exact", head: true }).eq("assessment_id", id);
    checked(questions);
    if (!questions.count) checked(await db.from("questions").insert(Array.from({ length: 6 }, (_, i) => ({
      assessment_id: id, competency_id: competency[i % 2], question_en: "Synthetic question " + (i + 1),
      question_ar: "سؤال اختباري " + (i + 1), options_en: ["Synthetic highest", "Synthetic medium", "Synthetic low", "Synthetic zero"],
      options_ar: ["الأفضل", "متوسط", "منخفض", "الأقل"], options_scores: [5, 3, 1, 0],
    }))));
    checked(await db.auth.admin.createUser({ email, password, email_confirm: true }));
    const wizard = await admin.goto(origin + "/admin/access-center", { waitUntil: "networkidle2" });
    const screen = await admin.$eval("body", el => el.innerText);
    assert.match(screen.slice(0, 1000), /Create Assessment Access/, `Wizard HTTP ${wizard.status()} at ${new URL(admin.url()).pathname}`);
    const button = text => click(admin, "button", text);
    await admin.waitForFunction(name => {
      const buttons = [...document.querySelectorAll("button")];
      if (buttons.some(el => el.innerText.includes(name) && el.getClientRects().length)) return true;
      buttons.find(el => el.innerText.trim() === "Create Assessment Access")?.click();
      return false;
    }, { polling: 500, timeout: 30000 }, name);
    await button(name);
    await button("Continue");
    await click(admin, "label", kind === "free" ? "Complimentary" : "Individual");
    await button("Continue");
    await admin.type("#participant-name", name + " participant");
    await admin.type("#participant-email", email);
    await admin.type("#individual-commercial-reference", "Synthetic local authorization");
    if (kind === "paid") {
      await admin.click("#issuance-type");
      await click(admin, '[role="option"]', "Offline Paid");
    }
    await button("Continue");
    await admin.click("#report-visibility");
    await click(admin, '[role="option"]', "Participant only");
    await button("Continue");
    let link;
    for (const action of ["Preview Issuance", "Issue Access"]) {
      const [response] = await Promise.all([
        admin.waitForResponse(res => res.url().endsWith("/assessment-access/individual/issue")), button(action),
      ]);
      const result = await response.json();
      assert.equal(result.ok, true, result.error?.message);
      if (action === "Issue Access") link = result.data.directAccessPath ?? result.data.output?.directAccessPath;
    }
    const issued = checked(await db.from("access_tokens").select("id,token_string,remaining_uses,entitlement_type")
      .eq("recipient_email", email).single());
    assert.equal(issued.remaining_uses, 1);
    assert.equal(issued.entitlement_type, kind === "free" ? "complimentary" : "individual");
    const participant = await makePage();
    assert.equal(link, "/" + slug + "?token=" + encodeURIComponent(issued.token_string));
    await participant.goto(origin + link, { waitUntil: "networkidle2" });
    await click(participant, "a", "English");
    await participant.waitForSelector('input[autocomplete="name"]');
    await participant.type('input[autocomplete="name"]', name + " participant");
    await participant.type('input[autocomplete="email"]', email);
    await participant.type('input[type="password"]', password);
    const [response] = await Promise.all([participant.waitForResponse(res => res.url().endsWith("/api/start-assessment")),
      click(participant, 'button:not([class*="h-11"])', "Sign In")]);
    const start = await response.json();
    assert.equal(response.status(), 200, start.error);
    const attemptId = start.attemptId;
    assert.ok(attemptId);
    const consumed = checked(await db.from("access_tokens").select("remaining_uses,is_used").eq("id", issued.id).single());
    assert.deepEqual(consumed, { remaining_uses: 0, is_used: true });
    console.log(kind + ": browser issuance and single-use redemption passed");
    await click(participant, "button", "Start the");
    for (let i = 1; i <= 6; i++) {
      await participant.waitForFunction(i => [...document.querySelectorAll("span")].some(el => el.textContent.trim() === i + "/6"), {}, i);
      await participant.waitForFunction(() => [...document.querySelectorAll("button")].some(el =>
        !el.disabled && el.innerText.trim().includes("Synthetic highest")));
      await participant.evaluate(() => {
        const option = [...document.querySelectorAll("button")].find(el =>
          !el.disabled && el.innerText.trim().includes("Synthetic highest"));
        if (!option) throw new Error("Highest-scoring choice no longer present");
        option.click();
      });
    }
    await participant.waitForFunction(() => location.pathname.endsWith("/results"), { timeout: 60000 });
    const scored = checked(await db.from("quiz_attempts").select("completed_at,total_percentage,answers").eq("id", attemptId).single());
    assert.ok(scored.completed_at);
    assert.equal(scored.answers.length, 6);
    assert.deepEqual(scored.answers.map(answer => answer.selectedOptionIndex), [0, 0, 0, 0, 0, 0]);
    assert.equal(scored.total_percentage, 100);
    console.log(kind + ": submitted six answers and verified the persisted 100% score");
    await click(participant, "button", "View Full Diagnostic Report");
    await participant.waitForSelector('[data-authorized-report="true"]');
    await admin.goto(origin + "/admin/participants/" + attemptId);
    assert.match(await admin.$eval("body", el => el.innerText), /Assessment Completed/);
    console.log(kind + ": six browser answers, 100%, authorized report and administration completion passed");
  }
} finally {
  if (seeded.length) checked(await db.from("assessments").update({ status: "draft" }).in("id", seeded));
  await browser.close();
}
