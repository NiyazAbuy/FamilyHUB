import { redirect } from "next/navigation";

// Reminders are shown in «План» (docs/DESIGN.md §4).
export default function RemindersPage() {
  redirect("/plan");
}
