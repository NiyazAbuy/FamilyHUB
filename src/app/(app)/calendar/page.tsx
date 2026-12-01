import { ComingSoonPage, comingSoonMetadata } from "@/components/app-shell/coming-soon";

export const generateMetadata = comingSoonMetadata("calendar");

export default function Page() {
  return <ComingSoonPage section="calendar" path="/calendar" />;
}
