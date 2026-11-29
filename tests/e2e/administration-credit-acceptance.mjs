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
const id = randomUUID();
const name = "Synthetic credit browser " + id;
const { error } = await db.from("companies").insert({ id, name,
  billing_email: id + "@example.invalid", package_size: 5, credits_balance: 2 });
assert.equal(error, null);
const browser = await puppeteer.launch({ executablePath: process.env.PHASE2_BROWSER_PATH, headless: true });
try {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", request => {
    const url = new URL(request.url());
    if ([origin, api].includes(url.origin) || url.protocol === "data:") void request.continue();
    else void request.abort();
  });
  const signIn = await fetch(origin + "/api/admin/offline-company/session", {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ secret: process.env.ADMIN_ACTIVATION_SECRET }),
  });
  assert.equal(signIn.status, 200);
  const [cookie] = signIn.headers.get("set-cookie").split(";");
  const i = cookie.indexOf("=");
  await page.setCookie({ url: origin, name: cookie.slice(0, i), value: cookie.slice(i + 1) });
  const click = async (label, dialog = false) => {
    const handle = await page.waitForFunction((label, dialog) =>
      [...document.querySelectorAll(dialog ? '[role="dialog"] button' : "button")]
        .find(button => button.textContent.trim() === label && !button.disabled && button.getClientRects().length),
    { timeout: 10000 }, label, dialog);
    await handle.asElement().evaluate(button => button.focus());
    await page.keyboard.press("Enter");
  };
  for (const [kind, label, qty, expected, allocation] of [
    ["add", "Add Credits", "3", 5, 8], ["remove", "Remove Credits", "1", 4, 7],
    ["restore", "Restore Credit", null, 5, 7],
  ]) {
    await page.goto(origin + "/admin/credits/" + id, { waitUntil: "networkidle2" });
    await click(label);
    if (qty) await page.type("#" + kind + "-credits-amount", qty);
    const reason = "Synthetic browser acceptance: " + kind;
    await page.type("#" + (qty ? kind + "-credits" : "restore-credit") + "-reason", reason);
    for (const button of ["Preview", qty ? "Confirm " + label : label]) {
      const [res] = await Promise.all([
        page.waitForResponse(res => res.url().endsWith("/api/admin/actions/credits/" + kind), { timeout: 12000 }),
        click(button, true),
      ]);
      const result = await res.json();
      assert.equal(result.ok, true, result.error?.message);
    }
    const company = await db.from("companies").select("credits_balance,package_size").eq("id", id).single();
    assert.deepEqual(company.data, { credits_balance: expected, package_size: allocation });
    const audit = await db.from("admin_action_audit").select("new_balance,reason")
      .eq("company_id", id).eq("action_id", "credits." + kind).eq("outcome", "succeeded").single();
    assert.deepEqual(audit.data, { new_balance: expected, reason });
    await page.reload({ waitUntil: "networkidle2" });
    assert.match(await page.$eval("body", el => el.innerText), /Credit history/i);
    assert.ok((await page.$eval("body", el => el.innerText)).includes(reason));
    console.log("Browser preview, confirmation, balance and audit passed:", kind);
  }
} finally {
  await browser.close();
}
