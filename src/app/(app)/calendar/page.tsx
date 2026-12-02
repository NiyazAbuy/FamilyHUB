import { redirect } from "next/navigation";

// The calendar is the month view of «План» (docs/DESIGN.md §4).
export default function CalendarPage() {
  redirect("/plan?view=month");
}
