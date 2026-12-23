import { redirect } from "next/navigation";
import { requirePageUser } from "@/server/auth/guards";

export const dynamic = "force-dynamic";

export default async function LegacyVaultRedirectPage() {
  await requirePageUser();
  redirect("/credentials");
}
