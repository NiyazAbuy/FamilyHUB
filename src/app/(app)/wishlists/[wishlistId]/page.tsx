import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

import { LoadingState, PageShell } from "@/components/shared/page-shell";
import { isAppError } from "@/lib/errors/app-error";
import { uuidSchema } from "@/lib/validation/http";
import { getActiveFamilyForUser, requirePageAuth } from "@/server/auth/page-auth";
import { getDb } from "@/server/db/client";
import { getWishlist, getWishlists } from "@/server/services/wishlists.service";

import { WishlistView } from "../wishlist-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Wishlist");
  return { title: t("title") };
}

export default async function WishlistPage({ params }: PageProps<"/wishlists/[wishlistId]">) {
  const t = await getTranslations("Wishlist");

  return (
    <PageShell title={t("title")}>
      <Suspense fallback={<LoadingState />}>
        <WishlistContent params={params} />
      </Suspense>
    </PageShell>
  );
}

async function WishlistContent({ params }: Pick<PageProps<"/wishlists/[wishlistId]">, "params">) {
  const { wishlistId } = await params;
  const { user } = await requirePageAuth(`/wishlists/${wishlistId}`);
  if (!uuidSchema.safeParse(wishlistId).success) notFound();
  const { active } = await getActiveFamilyForUser(user.id);
  if (!active) redirect("/onboarding");

  let wishlist;
  try {
    wishlist = await getWishlist(getDb(), user.id, wishlistId);
  } catch (error) {
    // Unknown lists and other families' lists look the same.
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  // A list of another of the user's families: show this family's lists.
  if (wishlist.familyId !== active.id) redirect("/wishlists");
  const people = await getWishlists(getDb(), user.id, active.id);

  return <WishlistView key={wishlist.id} initialPeople={people} initialWishlist={wishlist} />;
}
