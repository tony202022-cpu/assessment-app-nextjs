"use client";

import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export default function EmailReportButton({ attemptId, slug, arabic }: {
  attemptId: string;
  slug: string;
  arabic: boolean;
}) {
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");

  async function send() {
    setSending(true);
    setMessage("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setMessage(arabic ? "سجّل الدخول لإرسال تقريرك." : "Sign in to email your report.");
        return;
      }
      const response = await fetch("/api/send-report", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ attemptId, slug, lang: arabic ? "ar" : "en" }),
      });
      if (!response.ok) throw new Error("Delivery failed");
      setMessage(arabic ? "تم الإرسال إلى بريد حسابك." : "Sent to your account email.");
    } catch {
      setMessage(arabic ? "تعذّر إرسال التقرير. حاول لاحقًا." : "Could not send the report. Try again later.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div>
      <button type="button" disabled={sending} onClick={send}
        className="min-h-[44px] rounded-2xl bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">
        {sending ? (arabic ? "جارٍ الإرسال…" : "Sending…") : (arabic ? "أرسل تقريري بالبريد الإلكتروني" : "Email My Report")}
      </button>
      <p role="status" className="text-sm">{message}</p>
    </div>
  );
}
