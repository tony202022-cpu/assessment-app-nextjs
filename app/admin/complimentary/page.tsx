import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";
export default function ComplimentaryPage() {
  redirect("/admin/access-center");
}
