import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { getSupabaseAdmin } from "@/lib/offline-company";

export default async function AssessmentRouteLayout({ params, children }: {
  params: { slug: string };
  children: ReactNode;
}) {
  const client = getSupabaseAdmin();
  if (!client) notFound();
  const slug = params.slug.trim().toLowerCase();
  const canonicalSlug = slug === "scan" ? "outdoor-scan" : slug === "mri" ? "outdoor-mri" : slug;
  const { data, error } = await client.from("assessments").select("status").eq("slug", canonicalSlug).maybeSingle();
  if (error || data?.status === "draft") notFound();
  return children;
}
