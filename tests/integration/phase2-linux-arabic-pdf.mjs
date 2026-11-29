import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

assert.equal(process.platform, "linux");
assert.notEqual(process.env.REPORT_EMAIL_LOCAL_TEST, "1");
const require = createRequire(import.meta.url);
const seen = [];
const server = createServer((request, response) => {
  const url = new URL(request.url, "http://127.0.0.1");
  seen.push(url.pathname);
  if (url.pathname === "/fonts/Cairo-Regular.woff2") {
    response.setHeader("Content-Type", "font/woff2");
    return response.end(readFileSync(new URL("../../public/fonts/Cairo-Regular.woff2", import.meta.url)));
  }
  assert.equal(url.pathname, "/sme-business-health-mri/report");
  assert.equal(url.searchParams.get("lang"), "ar");
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.end(`<!doctype html><html lang="ar"><head><style>
    @font-face{font-family:Cairo;src:url('/fonts/Cairo-Regular.woff2')}
    body{font-family:Cairo,sans-serif}
  </style></head><body><main data-authorized-report="true" data-rtl="true" dir="rtl">
    <h1>تقرير اختباري باللغة العربية</h1>
  </main></body></html>`);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
try {
  const origin = `http://127.0.0.1:${server.address().port}`;
  const source = readFileSync(new URL("../../src/lib/arabic-report-pdf.ts", import.meta.url), "utf8");
  const result = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } });
  const compiled = { exports: {} };
  new Function("require", "module", "exports", result.outputText)((name) => {
    if (name === "server-only") return {};
    // Inject only the fixture origin so the renderer never contacts the network.
    if (name === "@/lib/report-app-origin") return { reportAppOrigin: () => origin };
    return require(name);
  }, compiled, compiled.exports);
  const pdf = Buffer.from(await compiled.exports.renderArabicReportPdf(
    "00000000-0000-4000-8000-000000000001", "", "",
  ));
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdf.length > 1000);
  assert.ok(seen.includes("/fonts/Cairo-Regular.woff2"));
  console.log(`Bundled Linux Chromium generated a ${pdf.length}-byte Arabic PDF from a loopback fixture using the application renderer.`);
} finally {
  await new Promise((resolve) => server.close(resolve));
}
