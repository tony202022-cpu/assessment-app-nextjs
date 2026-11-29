"use client";

import { Suspense, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { supabase } from "@/integrations/supabase/client";

function OpenReport() {
  const { slug } = useParams<{ slug: string }>();
  const search = useSearchParams();
  const attemptId = search.get("attemptId") ?? "";
  const arabic = search.get("lang") === "ar";
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sent, setSent] = useState(false);

  async function open(accessToken: string) {
    const proof = await fetch("/api/report-access/bind", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ attemptId }),
    });
    if (!proof.ok) throw new Error("Report unavailable");
    window.location.replace(`/${encodeURIComponent(slug)}/report?${new URLSearchParams({
      attemptId, lang: arabic ? "ar" : "en",
    })}`);
  }

  return (
    <main className="mx-auto max-w-md space-y-5 p-8" dir={arabic ? "rtl" : "ltr"}>
      <h1 className="text-2xl font-bold">{arabic ? "افتح تقريرك" : "Open your report"}</h1>
      <form className="space-y-4" onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setFailed(false);
        setSent(false);
        const form = new FormData(event.currentTarget);
        const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        try {
          if (submitter?.value === "session") {
            const { data } = await supabase.auth.getSession();
            if (!data.session) throw new Error("Sign-in required");
            await open(data.session.access_token);
            return;
          }
          // Use the existing Supabase sign-in mechanisms. The return URL
          // contains only the attempt and locale, and never grants access itself.
          const redirectTo = new URL(window.location.pathname, window.location.origin);
          redirectTo.searchParams.set("attemptId", attemptId);
          if (arabic) redirectTo.searchParams.set("lang", "ar");
          if (submitter?.value === "google") {
            const { error } = await supabase.auth.signInWithOAuth({
              provider: "google", options: { redirectTo: redirectTo.href },
            });
            if (error) throw error;
            return;
          }
          if (submitter?.value === "email-link") {
            const { error } = await supabase.auth.signInWithOtp({
              email: String(form.get("email") || ""),
              options: { emailRedirectTo: redirectTo.href, shouldCreateUser: false },
            });
            if (error) throw error;
            setSent(true);
            setBusy(false);
            return;
          }
          const { data, error } = await supabase.auth.signInWithPassword({
            email: String(form.get("email") || ""),
            password: String(form.get("password") || ""),
          });
          if (error || !data.session) throw new Error("Sign-in failed");
          await open(data.session.access_token);
        } catch {
          setFailed(true);
          setBusy(false);
        }
      }}>
        <label className="block">{arabic ? "البريد الإلكتروني" : "Email"}
          <input className="block w-full rounded border p-2" required name="email" type="email" autoComplete="email" />
        </label>
        <label className="block">{arabic ? "كلمة المرور" : "Password"}
          <input className="block w-full rounded border p-2" required name="password" type="password" autoComplete="current-password" />
        </label>
        <button className="rounded bg-slate-900 px-4 py-2 text-white" disabled={busy}>
          {arabic ? "تسجيل الدخول وفتح التقرير" : "Sign in and open report"}
        </button>
        <div className="flex flex-wrap gap-4">
          <button formNoValidate value="session" disabled={busy}>{arabic ? "متابعة بحسابك الحالي" : "Continue with signed-in account"}</button>
          <button formNoValidate value="email-link" disabled={busy}>{arabic ? "أرسل رابط تسجيل الدخول" : "Send a sign-in link"}</button>
          <button formNoValidate value="google" disabled={busy}>{arabic ? "تابع باستخدام Google" : "Continue with Google"}</button>
        </div>
        {sent && <p role="status">{arabic ? "تحقق من بريدك الإلكتروني." : "Check your email for the sign-in link."}</p>}
        {failed && <p role="alert">{arabic ? "تعذّر فتح التقرير بهذا الحساب." : "This account could not open the report."}</p>}
      </form>
    </main>
  );
}

export default function Page() {
  return <Suspense><OpenReport /></Suspense>;
}
