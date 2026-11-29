import "server-only";

const productionOrigin = "https://app.careerlabsai.com";

export function reportAppOrigin(
  localHostname: "localhost" | "127.0.0.1",
  env = process.env,
): string {
  if (env.VERCEL_ENV && env.REPORT_EMAIL_LOCAL_TEST === "1") {
    throw new Error("Report local-test mode cannot run on Vercel.");
  }
  const explicit = env.REPORT_APP_ORIGIN?.trim();
  if (explicit) {
    const url = new URL(explicit);
    if (url.protocol !== "https:" || url.username || url.password ||
        (explicit !== url.origin && explicit !== `${url.origin}/`)) {
      throw new Error("REPORT_APP_ORIGIN must be a bare HTTPS origin.");
    }
    if (env.VERCEL_ENV === "preview" && url.origin === productionOrigin) {
      throw new Error("Report previews require a separate application origin.");
    }
    return url.origin;
  }
  if (env.VERCEL_ENV === "preview") {
    throw new Error("REPORT_APP_ORIGIN is required for report previews.");
  }
  if (env.REPORT_EMAIL_LOCAL_TEST === "1" && !env.VERCEL_ENV) {
    return `http://${localHostname}:3000`;
  }
  return productionOrigin;
}
