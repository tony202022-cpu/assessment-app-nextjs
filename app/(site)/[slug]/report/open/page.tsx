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

  return (
    <main className="mx-auto max-w-md space-y-5 p-8" dir={arabic ? "rtl" : "ltr"}>
      <h1 className="text-2xl font-bold">{arabic ? "افتح تقريرك" : "Open your report"}</h1>
      <form className="space-y-4" onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setFailed(false);
        const form = new FormData(event.currentTarget);
        try {
          const { data, error } = await supabase.auth.signInWithPassword({
            email: String(form.get("email") || ""),
            password: String(form.get("password") || ""),
          });
          if (error || !data.session) throw new Error("Sign-in failed");
          const proof = await fetch("/api/report-access/bind", {
            method: "POST",
            headers: { Authorization: `Bearer ${data.session.access_token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ attemptId }),
          });
          if (!proof.ok) throw new Error("Report unavailable");
          window.location.replace(`/${encodeURIComponent(slug)}/report?${new URLSearchParams({
            attemptId, lang: arabic ? "ar" : "en",
          })}`);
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
        {failed && <p role="alert">{arabic ? "تعذّر فتح التقرير بهذا الحساب." : "This account could not open the report."}</p>}
      </form>
    </main>
  );
}

export default function Page() {
  return <Suspense><OpenReport /></Suspense>;
}
