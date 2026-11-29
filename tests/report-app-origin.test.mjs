import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("../src/lib/report-app-origin.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
});
const compiled = { exports: {} };
new Function("require", "module", "exports", outputText)((name) => {
  assert.equal(name, "server-only");
  return {};
}, compiled, compiled.exports);
const { reportAppOrigin } = compiled.exports;

test("preserves production and both existing loopback origins", () => {
  assert.equal(reportAppOrigin("localhost", { VERCEL_ENV: "production" }), "https://app.careerlabsai.com");
  for (const hostname of ["localhost", "127.0.0.1"]) {
    assert.equal(reportAppOrigin(hostname, { REPORT_EMAIL_LOCAL_TEST: "1" }), `http://${hostname}:3000`);
  }
});

test("uses explicitly configured staging even when staged as a separate Vercel project", () => {
  for (const VERCEL_ENV of ["preview", "production"]) {
    assert.equal(reportAppOrigin("localhost", {
      VERCEL_ENV, REPORT_APP_ORIGIN: "https://career-labs-staging.vercel.app/",
    }), "https://career-labs-staging.vercel.app");
  }
});

test("rejects unsafe origins and prevents previews from falling back to production", () => {
  for (const REPORT_APP_ORIGIN of [
    "http://staging.vercel.app", "https://user:pass@staging.vercel.app",
    "https://staging.vercel.app/report", "https://staging.vercel.app/?q=1",
    "https://staging.vercel.app/#hash", "https://app.careerlabsai.com",
  ]) {
    assert.throws(() => reportAppOrigin("localhost", { VERCEL_ENV: "preview", REPORT_APP_ORIGIN }));
  }
  assert.throws(() => reportAppOrigin("localhost", { VERCEL_ENV: "preview" }));
  assert.throws(() => reportAppOrigin("localhost", { VERCEL_ENV: "production", REPORT_EMAIL_LOCAL_TEST: "1" }));
});
