import { ComingSoonPage, comingSoonMetadata } from "@/components/app-shell/coming-soon";

export const generateMetadata = comingSoonMetadata("tasks");

export default function Page() {
  return <ComingSoonPage section="tasks" path="/tasks" />;
}
