import { ComingSoonPage, comingSoonMetadata } from "@/components/app-shell/coming-soon";

export const generateMetadata = comingSoonMetadata("inventory");

export default function Page() {
  return <ComingSoonPage section="inventory" path="/inventory/expiring" />;
}
