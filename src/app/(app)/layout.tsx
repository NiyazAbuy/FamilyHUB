import { AppShell } from "@/components/app-shell/app-shell";

import { QuickAddSlot } from "./_quick-add/quick-add-slot";

export default function SignedInLayout({ children }: LayoutProps<"/">) {
  return <AppShell quickAdd={<QuickAddSlot />}>{children}</AppShell>;
}
