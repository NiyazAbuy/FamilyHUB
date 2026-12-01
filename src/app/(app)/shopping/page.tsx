import { ComingSoonPage, comingSoonMetadata } from "@/components/app-shell/coming-soon";

export const generateMetadata = comingSoonMetadata("shopping");

export default function Page() {
  return <ComingSoonPage section="shopping" path="/shopping" />;
}
