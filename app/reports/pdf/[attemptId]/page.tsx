import { notFound } from "next/navigation";
import BackupReport from "../[attemptId]-BACKUP/page";
import PdfLayout from "../[attemptId]-BACKUP/layout";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function LegacyBackupPath({
  params,
  searchParams,
}: {
  params: { attemptId: string };
  searchParams?: { lang?: string; managerToken?: string };
}) {
  // App Router treats [attemptId]-BACKUP as a literal segment.
  const match = /^([a-f0-9-]{36})-BACKUP$/i.exec(params.attemptId);
  if (!match) notFound();
  return <PdfLayout>{await BackupReport({ params: { attemptId: match[1] }, searchParams })}</PdfLayout>;
}
