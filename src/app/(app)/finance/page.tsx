import { ComingSoonPage, comingSoonMetadata } from "@/components/app-shell/coming-soon";

export const generateMetadata = comingSoonMetadata("finance");

export default function Page() {
  return <ComingSoonPage section="finance" path="/finance" />;
}
