import "server-only";
import chromium from "@sparticuz/chromium";
import puppeteer from "puppeteer-core";
import { reportAppOrigin } from "@/lib/report-app-origin";

export async function renderArabicReportPdf(
  attemptId: string,
  managerToken: string,
  cookieHeader: string,
) {
  const local = process.env.REPORT_EMAIL_LOCAL_TEST === "1";
  const origin = reportAppOrigin("localhost");
  const url = new URL("/sme-business-health-mri/report", origin);
  url.searchParams.set("attemptId", attemptId);
  url.searchParams.set("lang", "ar");
  if (managerToken) url.searchParams.set("managerToken", managerToken);
  const response = await fetch(url, {
    headers: { cookie: cookieHeader },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("Report rendering unavailable");
  const html = await response.text();
  const browser = await puppeteer.launch({
    executablePath: local ? process.env.PHASE2_BROWSER_PATH : await chromium.executablePath(),
    args: local ? [] : chromium.args,
    headless: true,
  });
  try {
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      const asset = new URL(request.url());
      const allowed = asset.origin === origin &&
        (asset.pathname.startsWith("/_next/static/") || asset.pathname.startsWith("/fonts/"));
      if (allowed || asset.protocol === "data:") void request.continue();
      else void request.abort();
    });
    await page.setContent(html.replace("<head>", `<head><base href="${origin}/">`), {
      waitUntil: "networkidle0",
      timeout: 15000,
    });
    if (!(await page.$('[data-authorized-report="true"][data-rtl="true"]'))) {
      throw new Error("Authorized Arabic report was not rendered");
    }
    return await page.pdf({ format: "A4", printBackground: true });
  } finally {
    await browser.close();
  }
}
