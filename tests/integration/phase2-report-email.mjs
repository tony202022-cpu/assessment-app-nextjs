import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const url = "http://127.0.0.1:54321";
assert.equal(process.env.SUPABASE_URL, url);
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, url);
assert.equal(process.env.REPORT_EMAIL_LOCAL_TEST, "1");
const storage = { persistSession: false, autoRefreshToken: false };
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: storage });
const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: storage });
const email = `phase2-${randomUUID()}@example.invalid`;
const password = randomUUID();
const { data: { user }, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
assert.equal(error, null);
const attemptId = randomUUID();
const endpoint = "http://127.0.0.1:3000/api/send-report";
function send(body, token) {
  return fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
}
try {
  const inserted = await admin.from("quiz_attempts").insert({
    id: attemptId, user_id: user.id, assessment_id: "outdoor_sales_scan",
    score: 10, total_questions: 30, answers: [], completed_at: new Date().toISOString(),
  });
  assert.equal(inserted.error, null);
  const signedIn = await client.auth.signInWithPassword({ email, password });
  assert.equal(signedIn.error, null);
  const token = signedIn.data.session.access_token;
  const payload = { attemptId, slug: "outdoor-scan" };
  assert.equal((await send(payload)).status, 401);
  assert.equal((await send({ ...payload, email: "other@example.invalid" }, token)).status, 400);
  assert.equal((await send({ ...payload, reportUrl: "https://example.invalid" }, token)).status, 400);
  assert.equal((await send({ ...payload, slug: "outdoor-mri" }, token)).status, 403);
  const parallel = await Promise.all(Array.from({ length: 4 }, () => send(payload, token)));
  assert.deepEqual(parallel.map((response) => response.status).sort(), [200, 200, 200, 429]);
  assert.equal((await send(payload, token)).status, 429);
  const mailbox = await fetch("http://127.0.0.1:54329/api/v1/messages").then((r) => r.json());
  const received = mailbox.messages.filter((m) => m.To.some((to) => to.Address === email));
  assert.equal(received.length, 3);
  const message = await fetch(`http://127.0.0.1:54329/api/v1/message/${received[0].ID}`).then((r) => r.json());
  assert.match(message.Text, new RegExp(`http://127\\.0\\.0\\.1:3000/outdoor-scan/report/open\\?attemptId=${attemptId}`));
  assert.doesNotMatch(message.Text, /managerToken|Bearer/);
  console.log("Mailpit report delivery, recipient, URL and rate-limit checks passed.");
} finally {
  await admin.from("quiz_attempts").delete().eq("id", attemptId);
  await admin.auth.admin.deleteUser(user.id);
}
