import { ComingSoonPage, comingSoonMetadata } from "@/components/app-shell/coming-soon";

export const generateMetadata = comingSoonMetadata("activity");

export default function Page() {
  return <ComingSoonPage section="activity" path="/activity" />;
}
