import { getShellData } from "@/components/app-shell/shell-data";

import { QuickAddHost } from "./quick-add-host";

// Renders the add sheet once the active family is known; nothing for users
// without a family (onboarding) or anonymous visitors.
export async function QuickAddSlot() {
  const data = await getShellData();
  if (!data?.active) return null;
  return (
    <QuickAddHost
      familyId={data.active.id}
      timeZone={data.active.timezone}
      currentUserId={data.user.id}
    />
  );
}
