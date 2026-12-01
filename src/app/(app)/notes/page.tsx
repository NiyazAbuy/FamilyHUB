import { ComingSoonPage, comingSoonMetadata } from "@/components/app-shell/coming-soon";

export const generateMetadata = comingSoonMetadata("notes");

export default function Page() {
  return <ComingSoonPage section="notes" path="/notes" />;
}
