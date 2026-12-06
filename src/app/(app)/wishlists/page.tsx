import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { openMemberWishlist } from "@/server/services/wishlists.service";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Wishlist");
  return { title: t("title") };
}

// «Вишлист» opens the user's own list (created on first visit).
export default async function WishlistsPage() {
  const t = await getTranslations("Wishlist");

  return (
    <PageShell title={t("title")}>
      <Suspense fallback={<LoadingState />}>
        <OpenOwnList />
      </Suspense>
    </PageShell>
  );
}

async function OpenOwnList(): Promise<null> {
  const { user } = await requirePageAuth("/wishlists");
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");
  const own = await openMemberWishlist(getDb(), user.id, active.id, user.id);
  redirect(`/wishlists/${own.id}`);
}
