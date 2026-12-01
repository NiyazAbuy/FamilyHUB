import "server-only";

import { cache } from "react";

import { getActiveFamilyForUser } from "@/server/auth/page-auth";
import { getCurrentAuth } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getSettings } from "@/server/services/settings.service";

// Everything the shell needs, loaded once per request and shared by the
// separate Suspense boundaries (sidebar, mobile header). Pages enforce
// authentication themselves; the shell renders nothing for anonymous users.
export const getShellData = cache(async () => {
  const auth = await getCurrentAuth();
  if (!auth) return null;
  const [{ active, families }, settings] = await Promise.all([
    getActiveFamilyForUser(auth.user.id),
    getSettings(getDb(), auth.user.id),
  ]);
  return { user: auth.user, active, families, settings };
});
