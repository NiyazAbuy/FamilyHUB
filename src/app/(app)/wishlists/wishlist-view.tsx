"use client";

import { Check, ChevronRight, Gift, MoreHorizontal, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import { cn } from "cn";

import { useFamilyEvents } from "@/components/realtime/use-family-events";
import { EmptyState } from "@/components/shared/states";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { apiRequest, errorCodeOf } from "@/lib/api/client";
import type { WishDto, WishlistDto, WishlistSummaryDto } from "@/server/services/wishlists.service";

import { ErrorText } from "../shopping/shopping-shared";

import { CreatePersonListSheet, PersonListActionsSheet } from "./person-list-dialogs";
import { WishCard } from "./wish-card";
import { WishFormSheet } from "./wish-form";
import { WishSheet } from "./wish-sheet";

const chipClass = (current: boolean) =>
  cn(
    "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
    current
      ? "border-primary bg-primary text-primary-foreground"
      : "bg-background text-muted-foreground hover:text-foreground",
  );

export function WishlistView({
  initialPeople,
  initialWishlist,
}: {
  initialPeople: WishlistSummaryDto[];
  initialWishlist: WishlistDto;
}) {
  const t = useTranslations("Wishlist");
  const router = useRouter();
  const [people, setPeople] = useState(initialPeople);
  const [wishlist, setWishlist] = useState(initialWishlist);
  const [error, setError] = useState<string | null>(null);
  const [openWishId, setOpenWishId] = useState<string | null>(null);
  const [form, setForm] = useState<{ key: number; wish: WishDto | null } | null>(null);
  const [personSheet, setPersonSheet] = useState<"create" | "actions" | null>(null);
  const familyId = wishlist.familyId;

  const refresh = useCallback(async () => {
    try {
      const [nextPeople, nextWishlist] = await Promise.all([
        apiRequest<WishlistSummaryDto[]>(`/families/${familyId}/wishlists`),
        apiRequest<WishlistDto>(`/wishlists/${wishlist.id}`),
      ]);
      setPeople(nextPeople);
      setWishlist(nextWishlist);
      setError(null);
    } catch (err) {
      // The list was deleted by someone else: go back to one's own list.
      if (errorCodeOf(err) === "NOT_FOUND") router.replace("/wishlists");
      else setError(t("loadError"));
    }
  }, [familyId, wishlist.id, router, t]);

  useFamilyEvents(familyId, {
    onChange: (event) => {
      if (event.entity === "wishlist" || event.entity === "wishlist_item") void refresh();
    },
    onReconnect: () => void refresh(),
  });

  async function openMember(userId: string) {
    try {
      const opened = await apiRequest<{ id: string }>(
        `/families/${familyId}/wishlists/members/${userId}`,
        { method: "POST" },
      );
      router.push(`/wishlists/${opened.id}`);
    } catch {
      setError(t("loadError"));
    }
  }

  const active = wishlist.items.filter((wish) => wish.status === "ACTIVE");
  const received = wishlist.items.filter((wish) => wish.status === "RECEIVED");
  const openWish = wishlist.items.find((wish) => wish.id === openWishId) ?? null;
  const own = !wishlist.canReserve;

  return (
    <>
      <nav
        aria-label={t("peopleLabel")}
        className="-mx-1 scrollbar-none overflow-x-auto px-1 py-0.5"
      >
        <ul className="flex gap-1.5">
          {people.map((person) => {
            const current = person.id === wishlist.id;
            const label = person.mine ? t("me") : person.name;
            const avatar =
              person.kind === "MEMBER" ? (
                <UserAvatar
                  name={person.name}
                  photoUrl={person.photoUrl}
                  className="-ml-2 size-7 text-xs"
                />
              ) : null;
            return (
              <li key={person.id ?? person.userId} className="shrink-0">
                {person.id ? (
                  <Link
                    href={`/wishlists/${person.id}`}
                    aria-current={current ? "page" : undefined}
                    className={chipClass(current)}
                  >
                    {avatar}
                    <span className="max-w-40 truncate">{label}</span>
                  </Link>
                ) : (
                  <button
                    type="button"
                    className={chipClass(false)}
                    onClick={() => person.userId && void openMember(person.userId)}
                  >
                    {avatar}
                    <span className="max-w-40 truncate">{label}</span>
                  </button>
                )}
              </li>
            );
          })}
          <li className="shrink-0">
            <button
              type="button"
              onClick={() => setPersonSheet("create")}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-dashed px-3.5 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <Plus aria-hidden className="size-4" />
              {t("newPersonList")}
            </button>
          </li>
        </ul>
      </nav>

      {(wishlist.canEdit || wishlist.kind === "PERSON") && (
        <div className="flex items-center gap-2">
          {wishlist.canEdit && (
            <Button
              className="h-11 gap-2 px-4"
              onClick={() => setForm({ key: Date.now(), wish: null })}
            >
              <Plus aria-hidden />
              {t("add")}
            </Button>
          )}
          {wishlist.kind === "PERSON" && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("listActions", { name: wishlist.name })}
              onClick={() => setPersonSheet("actions")}
            >
              <MoreHorizontal aria-hidden />
            </Button>
          )}
        </div>
      )}

      <ErrorText message={error} />

      {active.length > 0 ? (
        <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3">
          {active.map((wish) => (
            <li key={wish.id} className="min-w-0">
              <WishCard wish={wish} onOpen={() => setOpenWishId(wish.id)} />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={Gift}
          title={own ? t("emptyOwnTitle") : t("emptyTitle")}
          description={own ? t("emptyOwnDescription") : t("emptyDescription")}
        />
      )}

      {received.length > 0 && (
        <details className="group rounded-xl border bg-card">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-xl px-4 font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            <Check aria-hidden className="size-4 text-primary" />
            <span className="flex-1">{t("receivedTitle", { count: received.length })}</span>
            <ChevronRight
              aria-hidden
              className="size-4 text-muted-foreground transition-transform group-open:rotate-90"
            />
          </summary>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-5 border-t p-4 sm:grid-cols-3">
            {received.map((wish) => (
              <li key={wish.id} className="min-w-0">
                <WishCard wish={wish} muted onOpen={() => setOpenWishId(wish.id)} />
              </li>
            ))}
          </ul>
        </details>
      )}

      {openWish && (
        <WishSheet
          key={openWish.id}
          wish={openWish}
          wishlist={wishlist}
          onClose={() => setOpenWishId(null)}
          onEdit={() => {
            setOpenWishId(null);
            setForm({ key: Date.now(), wish: openWish });
          }}
          onChanged={() => void refresh()}
        />
      )}

      {form && (
        <WishFormSheet
          key={form.key}
          open
          onOpenChange={(open) => !open && setForm(null)}
          wishlistId={wishlist.id}
          wish={form.wish}
          onSaved={() => void refresh()}
        />
      )}

      <CreatePersonListSheet
        familyId={familyId}
        open={personSheet === "create"}
        onOpenChange={(open) => setPersonSheet(open ? "create" : null)}
      />
      {wishlist.kind === "PERSON" && personSheet === "actions" && (
        <PersonListActionsSheet
          wishlist={wishlist}
          open
          onOpenChange={(open) => setPersonSheet(open ? "actions" : null)}
          onRenamed={() => void refresh()}
        />
      )}
    </>
  );
}
