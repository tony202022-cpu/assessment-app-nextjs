import nodemailer from "nodemailer";
import { getSupabaseAdmin } from "@/lib/offline-company";
import { reportAppOrigin } from "@/lib/report-app-origin";
import { ReportAuthorizationService } from "@/modules/report-authorization/report-authorization-service";

export const runtime = "nodejs";

function reply(status: number, body: object, extraHeaders?: Record<string, string>) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...extraHeaders },
  });
}

export async function POST(request: Request) {
  try {
    const bearer = request.headers.get("authorization")?.match(/^Bearer (\S+)$/);
    if (!bearer) return reply(401, { error: "Sign in to email your report." });

    const body = await request.json().catch(() => null);
    if (!body || typeof body.attemptId !== "string" ||
        typeof body.slug !== "string" || !/^[a-z0-9-]{1,100}$/.test(body.slug) ||
        (body.lang !== undefined && body.lang !== "en" && body.lang !== "ar") ||
        Object.keys(body).some((key) => !["attemptId", "slug", "lang"].includes(key))) {
      return reply(400, { error: "Invalid report request." });
    }

    const database = getSupabaseAdmin();
    if (!database) return reply(503, { error: "Email delivery is unavailable." });
    const { data: { user }, error } = await database.auth.getUser(bearer[1]);
    if (error || !user?.email_confirmed_at || !user.email ||
        !/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(user.email)) {
      return reply(401, { error: "A verified account email is required." });
    }

    const allowed = await new ReportAuthorizationService().authorizeAttemptAccess({
      attemptId: body.attemptId,
      expectedAssessmentSlug: body.slug,
      headers: request.headers,
      actorHint: "participant",
      purpose: "email",
    });
    if (!allowed.authorized || allowed.actor.type !== "participant" ||
        allowed.attempt.userId !== user.id || !allowed.attempt.completedAt) {
      return reply(403, { error: "Report delivery is unavailable for this attempt." });
    }

    const quota = await database.rpc("reserve_report_email", { p_user_id: user.id });
    if (quota.error) {
      return reply(503, { error: "Email delivery is unavailable." });
    }
    if (quota.data !== true) {
      return reply(429, { error: "Please try again later." }, { "Retry-After": "900" });
    }

    const local = process.env.REPORT_EMAIL_LOCAL_TEST === "1";
    const origin = reportAppOrigin("127.0.0.1");
    const link = new URL(`/${body.slug}/report/open`, origin);
    link.searchParams.set("attemptId", allowed.attempt.id);
    if (body.lang === "ar") link.searchParams.set("lang", "ar");
    const host = local ? "127.0.0.1" : process.env.SMTP_HOST;
    const port = local ? 54325 : Number(process.env.SMTP_PORT);
    const from = local ? "reports@example.invalid" : process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;
    if (!host || !port || !from || (!local && !pass)) {
      return reply(503, { error: "Email delivery is unavailable." });
    }

    const transport = nodemailer.createTransport({
      host, port, secure: !local,
      auth: local ? undefined : { user: from, pass },
    });
    await transport.sendMail({
      from,
      to: { address: user.email, name: "" },
      subject: body.lang === "ar" ? "تقرير تقييم Career Labs AI" : "Your Career Labs AI assessment report",
      text: body.lang === "ar" ? `سجّل الدخول بحساب التقييم لفتح تقريرك: ${link.href}`
        : `Sign in with your assessment account to open your report: ${link.href}`,
    });
    return reply(200, { success: true });
  } catch {
    return reply(503, { error: "Email delivery is unavailable." });
  }
}
