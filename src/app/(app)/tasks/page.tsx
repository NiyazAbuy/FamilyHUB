import { redirect } from "next/navigation";

// Tasks are part of «План» (docs/DESIGN.md §4); the old address keeps working.
export default function TasksPage() {
  redirect("/plan");
}
