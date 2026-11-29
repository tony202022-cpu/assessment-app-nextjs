import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import puppeteer from "puppeteer-core";
import { createClient } from "@supabase/supabase-js";

const origin = "http://localhost:3000";
const api = "http://127.0.0.1:54321";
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
    await handle.asElement().click();
  }
  async function issue(credits) {
    await page.goto(`${origin}/admin/access-center`, { waitUntil: "networkidle2" });
    await click("button", "Create Assessment Access");
    await click("button", "Advanced Outdoor Sales MRI");
    await click("button", "Continue");
    await click("label", "Company");
    await click("button", "Continue");
    await page.waitForSelector("#existing-company");
    await page.click("#existing-company");
    await click('[role="option"]', name);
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
      assert.equal(payload.existingCompanyId, id);
      assert.equal(payload.credits, credits);
      if (!response.ok()) {
        const { error: { code, message, fields } = {} } = await response.json();
        assert.fail(`${action}: ${response.status()} ${code ?? ""} ${message ?? ""} ${Object.keys(fields ?? {}).join(",")}`);
      }
    }
    await page.waitForFunction(() => document.body.innerText.includes("Assessment access issued"));
    const row = await db.from("companies").select("credits_balance,package_size,manager_token").eq("id", id).single();
    assert.equal(row.error, null);
    assert.deepEqual(row.data, { credits_balance: 4 + credits, package_size: 5 + credits, manager_token: managerToken });
  }
  await issue(0);
  await issue(2);
  console.log("Existing-company wizard: zero and positive preview and execution passed.");
} finally {
  await browser.close();
}
