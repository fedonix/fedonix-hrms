import { redirect } from "next/navigation";

export default function LegacySalariesRedirectPage() {
  redirect("/finance/salaries");
}
