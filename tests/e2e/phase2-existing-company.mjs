import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import puppeteer from "puppeteer-core";
import { createClient } from "@supabase/supabase-js";

const origin = "http://localhost:3000";
const api = "http://127.0.0.1:54321";
const lang = process.env.PHASE2_LOCALE === "ar" ? "ar" : "en";
const arabic = lang === "ar";
const mode = process.env.PHASE2_JOURNEY || "sme";
assert.ok(["sme", "sme-company", "company", "legacy"].includes(mode));
const sme = mode === "sme";
const smeAssessment = sme || mode === "sme-company";
const companyJourney = mode === "company" || mode === "sme-company";
const slug = smeAssessment ? "sme-business-health-mri" : "outdoor-mri";
const assessmentId = smeAssessment ? "sme_business_health_mri" : "outdoor_sales_mri";
assert.equal(process.env.SUPABASE_URL, api);
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, api);
const db = createClient(api, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const id = randomUUID();
const name = `Wizard fixture ${id}`;
const managerToken = randomUUID();
const inserted = await db.from("companies").insert({
  id, name, manager_name: "Synthetic Manager", billing_email: `${id}@example.invalid`,
  manager_token: managerToken, package_size: 5, credits_balance: 4,
});
assert.equal(inserted.error, null);
const browser = await puppeteer.launch({
  executablePath: process.env.PHASE2_BROWSER_PATH,
  headless: true,
});
try {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin === origin || url.origin === api || url.protocol === "data:") void request.continue();
    else void request.abort();
  });
  const auth = await fetch(`${origin}/api/admin/offline-company/session`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ secret: process.env.ADMIN_ACTIVATION_SECRET }),
  });
  assert.equal(auth.status, 200);
  const cookie = auth.headers.get("set-cookie").split(";", 1)[0];
  await page.setCookie({ url: origin, name: cookie.split("=")[0], value: cookie.slice(cookie.indexOf("=") + 1) });
  async function click(selector, label) {
    const handle = await page.waitForFunction(
      (sel, text) => [...document.querySelectorAll(sel)].find((e) => e.innerText.trim().includes(text) && e.getClientRects().length && !e.disabled),
      {}, selector, label,
    );
    if (selector === '[role="option"]') {
      await handle.evaluate((option) => option.scrollIntoView({ block: "center" }));
    }
    await handle.asElement().click();
  }
  async function issue(credits, existing = true) {
    await page.goto(`${origin}/admin/access-center`, { waitUntil: "networkidle2" });
    await click("button", "Create Assessment Access");
    await click("button", smeAssessment ? "SME Business Health MRI" : "Advanced Outdoor Sales MRI");
    await click("button", "Continue");
    await click("label", "Company");
    await click("button", "Continue");
    await page.waitForSelector("#existing-company");
    if (existing) {
      await page.click("#existing-company");
      await click('[role="option"]', name);
    } else {
      await page.type("#company-name", `${name} new`);
      await page.type("#manager-name", "New Synthetic Manager");
      await page.type("#manager-email", `new-${id}@example.invalid`);
    }
    await page.type("#credits", String(credits));
    await page.type("#company-commercial-reference", `browser-${id}-${credits}`);
    await click("button", "Continue");
    await page.click("#report-visibility");
    await click('[role="option"]', "Manager only");
    await click("button", "Continue");
    for (const action of ["Preview Issuance", "Issue Access"]) {
      const pending = page.waitForResponse((res) => res.url().endsWith("/assessment-access/company/issue"));
      await click("button", action);
      const response = await pending;
      const payload = response.request().postDataJSON ? response.request().postDataJSON() : JSON.parse(response.request().postData());
      assert.equal(payload.existingCompanyId, existing ? id : null);
      assert.equal(payload.credits, credits);
      if (!response.ok()) {
        const { error: { code, message, fields } = {} } = await response.json();
        assert.fail(`${action}: ${response.status()} ${code ?? ""} ${message ?? ""} ${Object.keys(fields ?? {}).join(",")}`);
      }
    }
    await page.waitForFunction(() => document.body.innerText.includes("Assessment access issued"));
    const row = await db.from("companies").select("id,credits_balance,package_size,manager_token")
      .eq("billing_email", `${existing ? "" : "new-"}${id}@example.invalid`).single();
    assert.equal(row.error, null);
    assert.equal(row.data.credits_balance, (existing ? 4 : 0) + credits);
    assert.equal(row.data.package_size, (existing ? 5 : 0) + credits);
    if (existing) {
      assert.equal(row.data.id, id);
      assert.equal(row.data.manager_token, managerToken);
    } else {
      assert.notEqual(row.data.id, id);
      assert.ok(row.data.manager_token);
    }
  }
  const recipient = `${mode}-${id}@example.invalid`;
  let token;
  let companyId;
  if (sme) {
  await page.goto(`${origin}/admin/access-center`, { waitUntil: "networkidle2" });
  await click("button", "Create Assessment Access");
  await click("button", "Advanced SME Business Health MRI");
  await click("button", "Continue");
  await click("label", "Complimentary");
  await click("button", "Continue");
  await page.type("#participant-name", "Synthetic SME Participant");
  await page.type("#participant-email", recipient);
  await page.type("#individual-commercial-reference", `sme-browser-${id}`);
  await click("button", "Continue");
  await page.click("#report-visibility");
  await click('[role="option"]', "Participant only");
  await click("button", "Continue");
  for (const action of ["Preview Issuance", "Issue Access"]) {
    const pending = page.waitForResponse((res) => res.url().endsWith("/assessment-access/individual/issue"));
    await click("button", action);
    const response = await pending;
    if (!response.ok()) {
      const { error: { code, message } = {} } = await response.json();
      assert.fail(`SME ${action}: ${response.status()} ${code ?? ""} ${message ?? ""}`);
    }
  }
  await page.waitForFunction(() => document.body.innerText.includes("Assessment access issued"));
  token = await db.from("access_tokens").select("id,token_string,assessment_type,entitlement_type,remaining_uses")
    .eq("recipient_email", recipient).single();
  assert.equal(token.error, null);
  assert.equal(token.data.assessment_type, "sme_business_health_mri");
  assert.equal(token.data.entitlement_type, "complimentary");
  assert.equal(token.data.remaining_uses, 1);
  console.log("SME complimentary wizard: preview, confirmation and named entitlement passed.");
  } else {
    if (companyJourney) {
      await issue(1, false);
      const account = await db.from("companies").select("id,manager_token")
        .eq("billing_email", `new-${id}@example.invalid`).single();
      assert.equal(account.error, null);
      companyId = account.data.id;
      token = await db.from("access_tokens").select("id,token_string").eq("company_id", companyId).single();
    } else {
      companyId = randomUUID();
      const account = await db.from("companies").insert({
        id: companyId, name: arabic ? "Outdor Sales MRI Individual AR 1 credit Stripe" : "Sales MRI Individual EN - 1 Credit",
        billing_email: recipient, credits_balance: 1,
      });
      assert.equal(account.error, null);
      token = await db.from("access_tokens").insert({
        company_id: companyId, token_string: `mri_individual_${randomUUID()}`,
        assessment_type: assessmentId, is_used: false,
      }).select("id,token_string").single();
      const allocation = await db.from("credit_transactions").insert({
        company_id: companyId, amount: 1, description: "Synthetic Make allocation",
      });
      assert.equal(allocation.error, null);
    }
    assert.equal(token.error, null);
  }
  const password = randomUUID();
  const authUser = await db.auth.admin.createUser({ email: recipient, password, email_confirm: true });
  assert.equal(authUser.error, null);
  await page.deleteCookie({ url: origin, name: cookie.split("=")[0] });
  await page.goto(`${origin}/${slug}?token=${encodeURIComponent(token.data.token_string)}`, { waitUntil: "networkidle2" });
  await click("a", arabic ? "العربية" : "English");
  await page.waitForSelector('input[autocomplete="name"]');
  await page.type('input[autocomplete="name"]', "Synthetic SME Participant");
  await page.type('input[autocomplete="email"]', recipient);
  await page.type('input[type="password"]', password);
  const result = page.waitForResponse((res) => res.url().endsWith("/api/start-assessment"));
  await click('button:not([class*="h-11"])', arabic ? "تسجيل الدخول" : "Sign In");
  const started = await result;
  assert.equal(started.status(), 200);
  const { attemptId } = await started.json();
  await page.waitForFunction(() => location.pathname.endsWith("/instructions"));
  const attempt = await db.from("quiz_attempts").select("assessment_id,language,user_id,access_token_id").eq("id", attemptId).single();
  assert.equal(attempt.error, null);
  assert.deepEqual(attempt.data, {
    assessment_id: assessmentId, language: lang,
    user_id: authUser.data.user.id, access_token_id: token.data.id,
  });
  const consumption = await db.from("access_tokens").select("is_used,remaining_uses").eq("id", token.data.id).single();
  assert.equal(consumption.error, null);
  if (sme) assert.deepEqual(consumption.data, { is_used: true, remaining_uses: 0 });
  else {
    const wallet = await db.from("companies").select("credits_balance").eq("id", companyId).single();
    assert.equal(wallet.error, null);
    assert.equal(wallet.data.credits_balance, 0);
    const debit = await db.from("credit_transactions").select("id", { count: "exact", head: true })
      .eq("company_id", companyId).eq("amount", -1);
    assert.equal(debit.error, null);
    assert.equal(debit.count, 1);
  }
  console.log(`${mode} ${lang}: browser entry and consumption passed.`);
  const questionCount = await db.from("questions").select("id", { count: "exact", head: true })
    .eq("assessment_id", assessmentId);
  assert.equal(questionCount.error, null);
  if (questionCount.count === 0) {
    const questions = await db.from("questions").insert(Array.from({ length: 75 }, (_, i) => ({
      assessment_id: assessmentId, competency_id: "synthetic_competency",
      question_en: `Synthetic Phase 2 question ${i + 1}`, question_ar: `سؤال اختباري ${i + 1}`,
      options_en: ["Synthetic best answer", "Synthetic medium answer", "Synthetic low answer", "Synthetic zero answer"],
      options_ar: ["أفضل إجابة اختبارية", "إجابة اختبارية متوسطة", "إجابة اختبارية منخفضة", "إجابة اختبارية صفرية"],
      options_scores: [5, 3, 1, 0],
    })));
    assert.equal(questions.error, null);
  }
  await click("button", smeAssessment
    ? (arabic ? "ابدأ تشخيص صحة الشركة" : "Start the Business Health Diagnostic")
    : (arabic ? "ابدأ" : "Start the Field Sales Diagnostic"));
  for (let i = 1; i <= 75; i++) {
    await page.waitForFunction((number) => [...document.querySelectorAll("span")]
      .some((span) => span.textContent.trim() === `${number}/75`), {}, i);
    await click("button", arabic ? "أفضل إجابة اختبارية" : "Synthetic best answer");
  }
  await page.waitForFunction(() => /\/(results|completed)$/.test(location.pathname), { timeout: 60000 });
  const scored = await db.from("quiz_attempts").select("completed_at,total_percentage,answers").eq("id", attemptId).single();
  assert.equal(scored.error, null);
  assert.ok(scored.data.completed_at);
  assert.equal(scored.data.total_percentage, 100);
  assert.equal(scored.data.answers.length, 75);
  if (companyJourney) {
    const account = await db.from("companies").select("manager_token").eq("id", companyId).single();
    assert.equal(account.error, null);
    const reportPath = `/${slug}/report?attemptId=${attemptId}&lang=${lang}`;
    await page.goto(origin + reportPath, { waitUntil: "networkidle2" });
    assert.equal(await page.$('[data-authorized-report="true"]'), null);
    await page.goto(`${origin}/company/assessment-dashboard?assessment=${slug}&managerToken=${encodeURIComponent(account.data.manager_token)}`, { waitUntil: "networkidle2" });
    await page.waitForFunction(() => document.body.innerText.includes("Synthetic SME Participant") && document.body.innerText.includes("Completed"));
    await click("a", "View Report");
    await page.waitForSelector('[data-authorized-report="true"]');
    assert.equal(Buffer.from(await page.pdf()).subarray(0, 5).toString(), "%PDF-");
    console.log(`Company ${lang}: scoring, participant restriction, manager report and PDF passed.`);
  } else {
  await click("button", arabic ? "افتح التقرير التشخيصي الكامل" : "View Full Diagnostic Report");
  await page.waitForFunction(() => location.pathname.endsWith("/report"));
  await click("button", arabic ? "أرسل تقريري بالبريد الإلكتروني" : "Email My Report");
  await page.waitForFunction((text) => document.body.innerText.includes(text), {},
    arabic ? "تم الإرسال إلى بريد حسابك." : "Sent to your account email.");
  const pdf = await page.pdf();
  assert.equal(Buffer.from(pdf).subarray(0, 5).toString(), "%PDF-");
  console.log(`${mode} ${lang}: 75 answers, perfect score, participant report, browser print PDF and email passed.`);

  const download = `/${slug}/premium-pdf?attemptId=${attemptId}&lang=${lang}`;
  const authorizedPdf = sme ? await page.evaluate(async (path) => {
    const response = await fetch(path);
    return { status: response.status, contentType: response.headers.get("content-type"),
      failure: response.ok ? undefined : (await response.text()).slice(0, 300) };
  }, download) : null;
  if (sme) assert.equal((await fetch(origin + download)).status, 404);

  const mailbox = await fetch("http://127.0.0.1:54329/api/v1/messages").then((response) => response.json());
  const received = mailbox.messages.find((message) => message.To.some((to) => to.Address === recipient));
  assert.ok(received, "Expected report link in the synthetic mailbox");
  const mail = await fetch(`http://127.0.0.1:54329/api/v1/message/${received.ID}`).then((response) => response.json());
  const link = new URL(mail.Text.match(/https?:\/\/[^\s]+/)[0]);
  assert.equal(link.origin, "http://127.0.0.1:3000");
  assert.equal(link.pathname, `/${slug}/report/open`);
  assert.equal(link.searchParams.get("attemptId"), attemptId);
  assert.equal(link.searchParams.has("managerToken"), false);
  const otherDevice = await browser.createBrowserContext();
  try {
    const fresh = await otherDevice.newPage();
    await fresh.setRequestInterception(true);
    fresh.on("request", (request) => {
      const url = new URL(request.url());
      if ([origin, api].includes(url.origin) || url.protocol === "data:") void request.continue();
      else void request.abort();
    });
    // localhost is the runner's canonical origin; keep the mailed path/query.
    await fresh.goto(origin + link.pathname + link.search, { waitUntil: "networkidle2" });
    assert.doesNotMatch(await fresh.evaluate(() => document.body.innerText), /Google/i);
    await fresh.type('[name="email"]', recipient);
    await fresh.type('[name="password"]', password);
    await fresh.click("form button");
    await fresh.waitForFunction(() => location.pathname.endsWith("/report"));
    await fresh.waitForSelector("main a, main button");
  } finally {
    await otherDevice.close();
  }
  console.log(`${mode} report: fresh-browser email sign-in passed.`);
  if (process.env.PHASE2_PASSWORDLESS === "1") {
    const passwordless = await browser.createBrowserContext();
    try {
      const fresh = await passwordless.newPage();
      await fresh.setRequestInterception(true);
      fresh.on("request", (request) => {
        const url = new URL(request.url());
        if ([link.origin, api].includes(url.origin) || url.protocol === "data:") void request.continue();
        else void request.abort();
      });
      await fresh.goto(link.href, { waitUntil: "networkidle2" });
      await fresh.type('[name="email"]', recipient);
      await fresh.click('button[value="email-link"]');
      await fresh.waitForSelector('[role="status"]');
      let message;
      for (let i = 0; i < 15 && !message; i++) {
        const authMail = await fetch("http://127.0.0.1:54324/api/v1/messages").then((res) => res.json());
        message = authMail.messages.find((entry) => entry.To.some((to) => to.Address === recipient));
        if (!message) await new Promise((resolve) => setTimeout(resolve, 500));
      }
      assert.ok(message, "Expected synthetic Supabase sign-in email");
      const authMail = await fetch(`http://127.0.0.1:54324/api/v1/message/${message.ID}`).then((res) => res.json());
      const href = authMail.HTML.match(/href="([^"]+\/auth\/v1\/verify[^"]+)"/)?.[1].replaceAll("&amp;", "&");
      assert.ok(href, "Expected local verification URL");
      const authLink = new URL(href);
      assert.equal(authLink.origin, api);
      await fresh.goto(authLink.href, { waitUntil: "networkidle2" });
      await fresh.waitForSelector('button[value="session"]');
      await fresh.click('button[value="session"]');
      await fresh.waitForSelector('[data-authorized-report="true"]');
      console.log("Passwordless recovery: local magic link and owner-authorized report passed.");
    } finally {
      await passwordless.close();
    }
  }
  if (authorizedPdf) {
    assert.equal(authorizedPdf.status, 200, authorizedPdf.failure);
    assert.match(authorizedPdf.contentType, /^application\/pdf/);
    const bytesValid = await page.evaluate(async (path) =>
      new TextDecoder().decode((await (await fetch(path)).arrayBuffer()).slice(0, 5)) === "%PDF-", download);
    assert.ok(bytesValid);
  }
  }

  if (mode === "company") {
  const assigned = await db.from("companies").select("manager_token").eq("id", companyId).single();
  assert.equal(assigned.error, null);
  const printRoutes = [
    `/reports/pdf/mri/${attemptId}`,
    `/reports/pdf/${attemptId}-BACKUP`,
  ];
  for (const path of printRoutes) {
    assert.equal((await fetch(origin + path)).status, 404, `Anonymous print access: ${path.split("/").length}`);
    const document = await page.goto(
      `${origin}${path}?lang=${lang}&managerToken=${encodeURIComponent(assigned.data.manager_token)}`,
      { waitUntil: "networkidle2" },
    );
    assert.equal(document?.status(), 200, "Assigned manager should be able to open the print route");
    assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /Report not found|Missing assessment_id/);
  }
  console.log("Both legacy MRI print routes rejected anonymous access and allowed the assigned manager.");
  }
} finally {
  await browser.close();
}
