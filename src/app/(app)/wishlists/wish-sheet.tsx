"use client";

import { ExternalLink, Gift } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { apiRequest } from "@/lib/api/client";
import { urlHost } from "@/lib/wishlist";
import type { WishDto, WishlistDto } from "@/server/services/wishlists.service";

import { ErrorText } from "../shopping/shopping-shared";

import { useWishPrice } from "./wish-card";
import { useWishError } from "./wish-form";

// A wish opened from the grid: the big photo, the details, and what the viewer
// may do — the owner edits, others say «Я подарю».
export function WishSheet({
  wish,
  wishlist,
  onClose,
  onEdit,
  onChanged,
}: {
  wish: WishDto;
  wishlist: WishlistDto;
  onClose: () => void;
  onEdit: () => void;
  onChanged: () => void;
}) {
  const t = useTranslations("Wishlist");
  const tCommon = useTranslations("Common");
  const errorMessage = useWishError();
  const price = useWishPrice()(wish);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function run(action: () => Promise<unknown>, closeAfter = false) {
    setPending(true);
    setError(null);
    try {
      await action();
      onChanged();
      if (closeAfter) onClose();
    } catch (err) {
      setError(errorMessage(err));
      onChanged();
    } finally {
      setPending(false);
    }
  }

  const reservation = wish.reservation;
  const active = wish.status === "ACTIVE";

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={wish.title}
      closeLabel={tCommon("close")}
    >
      <div className="flex flex-col gap-4">
        {wish.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- the photo endpoint needs the session cookie
          <img
            src={wish.imageUrl}
            alt={wish.title}
            width={wish.imageWidth ?? undefined}
            height={wish.imageHeight ?? undefined}
            className="max-h-[55dvh] w-full rounded-xl border bg-muted object-contain"
          />
        ) : null}

        {(price || wish.comment) && (
          <div className="flex flex-col gap-1">
            {price && <p className="text-xl font-semibold tabular-nums">{price}</p>}
            {wish.comment && (
              <p className="break-words whitespace-pre-line text-muted-foreground">
                {wish.comment}
              </p>
            )}
          </div>
        )}

        {wish.url && (
          <a
            href={wish.url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className={buttonVariants({
              variant: "outline",
              className: "h-11 justify-center gap-2",
            })}
          >
            <ExternalLink aria-hidden />
            {t("whereToBuy", { host: urlHost(wish.url) })}
          </a>
        )}

        {wishlist.canReserve && active && (
          <div
            className="flex flex-col gap-2 rounded-xl border bg-accent/40 p-3"
            aria-live="polite"
          >
            {reservation && !reservation.mine ? (
              <p className="flex items-center gap-2 text-sm font-medium">
                <Gift aria-hidden className="size-4 text-primary" />
                {t("reservedBy", { name: reservation.name })}
              </p>
            ) : reservation?.mine ? (
              <>
                <p className="flex items-center gap-2 text-sm font-medium">
                  <Gift aria-hidden className="size-4 text-primary" />
                  {t("reservedByMe")}
                </p>
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    run(() =>
                      apiRequest(`/wishlist-items/${wish.id}/reservation`, { method: "DELETE" }),
                    )
                  }
                >
                  {t("release")}
                </Button>
              </>
            ) : (
              <>
                <Button
                  disabled={pending}
                  className="gap-2"
                  onClick={() =>
                    run(() =>
                      apiRequest(`/wishlist-items/${wish.id}/reservation`, { method: "PUT" }),
                    )
                  }
                >
                  <Gift aria-hidden />
                  {t("reserve")}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {wishlist.kind === "MEMBER"
                    ? t("reservedHint", { name: wishlist.name })
                    : t("reservedHintPerson")}
                </p>
              </>
            )}
          </div>
        )}

        <ErrorText message={error} />

        {wishlist.canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={pending} onClick={onEdit}>
              {t("edit")}
            </Button>
            <Button
              variant="outline"
              disabled={pending}
              onClick={() =>
                run(
                  () =>
                    apiRequest(`/wishlist-items/${wish.id}`, {
                      method: "PATCH",
                      body: { version: wish.version, status: active ? "RECEIVED" : "ACTIVE" },
                    }),
                  true,
                )
              }
            >
              {active ? t("markReceived") : t("markActive")}
            </Button>
            <Button variant="destructive" disabled={pending} onClick={() => setConfirmDelete(true)}>
              {t("delete")}
            </Button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t("deleteTitle")}
        description={t("deleteDescription", { title: wish.title })}
        confirmLabel={t("delete")}
        cancelLabel={tCommon("cancel")}
        destructive
        pending={pending}
        onConfirm={() =>
          run(() => apiRequest(`/wishlist-items/${wish.id}`, { method: "DELETE" }), true)
        }
      />
    </Sheet>
  );
}
