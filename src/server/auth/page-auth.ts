import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ACTIVE_FAMILY_COOKIE } from "@/lib/auth-cookies";
import { getDb } from "@/server/db/client";
import { resolveActiveFamily } from "@/server/services/families.service";

import { getCurrentAuth, type AuthContext } from "./session";

// For Server Components: returns the signed-in user or redirects to login,
// preserving the requested path. Must be called inside a <Suspense> boundary.
export async function requirePageAuth(returnTo: string): Promise<AuthContext> {
  const auth = await getCurrentAuth();
  if (!auth) redirect(`/login?returnTo=${encodeURIComponent(returnTo)}`);
  return auth;
}

// The family selected via the active-family cookie, re-verified against the
// user's current memberships.
export async function getActiveFamilyForUser(userId: string) {
  const remembered = (await cookies()).get(ACTIVE_FAMILY_COOKIE)?.value;
  return resolveActiveFamily(getDb(), userId, remembered);
}
