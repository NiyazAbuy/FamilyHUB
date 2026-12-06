"use client";

import { Gift } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";

import { cn } from "cn";

import type { WishDto } from "@/server/services/wishlists.service";

// "12000" → «12 000 ₽»; kopecks are shown only when there are any.
export function useWishPrice() {
  const format = useFormatter();
  return (wish: Pick<WishDto, "price" | "currency">) =>
    wish.price && wish.currency
      ? format.number(Number(wish.price), {
          style: "currency",
          currency: wish.currency,
          maximumFractionDigits: wish.price.includes(".") ? 2 : 0,
        })
      : null;
}

// A photo card: the photo is the point of the section, so it takes the card;
// the name and price sit quietly below it.
export function WishCard({
  wish,
  onOpen,
  muted = false,
}: {
  wish: WishDto;
  onOpen: () => void;
  muted?: boolean;
}) {
  const t = useTranslations("Wishlist");
  const price = useWishPrice()(wish);
  const reservation = wish.reservation;

  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex min-w-0 flex-col gap-1.5 rounded-xl text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span
        className={cn(
          "relative block aspect-[4/5] w-full overflow-hidden rounded-xl border bg-muted",
          muted && "opacity-60",
        )}
      >
        {wish.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- the photo endpoint needs the session cookie, which the image optimizer does not forward
          <img
            src={wish.thumbUrl}
            alt=""
            loading="lazy"
            decoding="async"
            width={wish.imageWidth ?? undefined}
            height={wish.imageHeight ?? undefined}
            className="size-full object-cover"
          />
        ) : (
          <span className="flex size-full flex-col items-center justify-center gap-1.5 text-muted-foreground">
            <Gift aria-hidden className="size-7" />
            <span className="text-xs">{t("noPhoto")}</span>
          </span>
        )}
        {reservation && (
          <span className="absolute inset-x-2 bottom-2 truncate rounded-full bg-background/90 px-2.5 py-1 text-xs font-medium text-foreground shadow-sm">
            {reservation.mine ? t("reservedByMe") : t("reservedBy", { name: reservation.name })}
          </span>
        )}
      </span>
      <span className="line-clamp-2 text-sm font-medium break-words">{wish.title}</span>
      {price && <span className="text-sm text-muted-foreground tabular-nums">{price}</span>}
    </button>
  );
}
