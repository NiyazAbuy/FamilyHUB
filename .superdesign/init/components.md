# Components — shared UI primitives

> Superdesign init file for Family Hub. Generated 2026-12-03 from the repository; regenerate when the files below change. Visual rules: `DESIGN.md`; behavior: `docs/DESIGN.md`.

Stack: Next.js 16 App Router, React 19, Tailwind CSS v4, shadcn/ui style `base-nova` on `@base-ui/react`, icons `lucide-react`, class merging via the `cn` package (`import { cn } from "cn"`). All UI text comes from `messages/ru.json` through `next-intl` (`useTranslations` / `getTranslations`).

Screen-specific primitives live next to their routes and are not copied here: status badges `ExpiryBadge` and `LowStockBadge` in `src/app/(app)/inventory/inventory-shared.tsx`, task rows and the completion circle in `src/app/(app)/plan/plan-rows.tsx`, filter chips inline in `src/app/(app)/plan/plan-view.tsx` and `src/app/(app)/shopping/[listId]/list-view.tsx`. Layout components are in `layouts.md`.

## Button

- File: `src/components/ui/button.tsx`
- shadcn base-nova button on @base-ui/react; variants default/outline/secondary/ghost/destructive/link; default and icon sizes are 44 px, lg/icon-lg 48 px, xs/sm compact.
- Key props: variant, size, className, ...ButtonPrimitive.Props

```tsx
import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

// `default`, `lg`, `icon` and `icon-lg` meet the 44 px touch target
// (docs/DESIGN.md §10). `xs`, `sm`, `icon-xs` and `icon-sm` are compact sizes
// for secondary controls that sit next to a larger tap target.
const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/80",
        outline:
          "border-border bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-11 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-12 gap-2 px-4 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        icon: "size-11",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-12",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
```

## Input

- File: `src/components/ui/input.tsx`
- Text input, 44 px tall; 16 px text on phones, 14 px from md; aria-invalid styling.
- Key props: type, className, ...input props

```tsx
import * as React from "react";
import { Input as InputPrimitive } from "@base-ui/react/input";
import { cn } from "cn";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "h-11 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
```

## Label

- File: `src/components/ui/label.tsx`
- Form label, text-sm medium.
- Key props: className, ...label props

```tsx
"use client";

import * as React from "react";
import { cn } from "cn";

function Label({ className, ...props }: React.ComponentProps<"label">) {
  return (
    <label
      data-slot="label"
      className={cn(
        "flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export { Label };
```

## Card (+ CardHeader, CardTitle, CardDescription, CardAction, CardContent, CardFooter)

- File: `src/components/ui/card.tsx`
- Surface with ring-1 ring-foreground/10, rounded-xl; sizes default/sm.
- Key props: size

```tsx
import * as React from "react";
import { cn } from "cn";

function Card({
  className,
  size = "default",
  ...props
}: React.ComponentProps<"div"> & { size?: "default" | "sm" }) {
  return (
    <div
      data-slot="card"
      data-size={size}
      className={cn(
        "group/card flex flex-col gap-(--card-spacing) overflow-hidden rounded-xl bg-card py-(--card-spacing) text-sm text-card-foreground ring-1 ring-foreground/10 [--card-spacing:--spacing(4)] has-data-[slot=card-footer]:pb-0 has-[>img:first-child]:pt-0 data-[size=sm]:[--card-spacing:--spacing(3)] data-[size=sm]:has-data-[slot=card-footer]:pb-0 *:[img:first-child]:rounded-t-xl *:[img:last-child]:rounded-b-xl",
        className,
      )}
      {...props}
    />
  );
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "group/card-header @container/card-header grid auto-rows-min items-start gap-1 rounded-t-xl px-(--card-spacing) has-data-[slot=card-action]:grid-cols-[1fr_auto] has-data-[slot=card-description]:grid-rows-[auto_auto] [.border-b]:pb-(--card-spacing)",
        className,
      )}
      {...props}
    />
  );
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-title"
      className={cn(
        "font-heading text-base leading-snug font-medium group-data-[size=sm]/card:text-sm",
        className,
      )}
      {...props}
    />
  );
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn("col-start-2 row-span-2 row-start-1 self-start justify-self-end", className)}
      {...props}
    />
  );
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="card-content" className={cn("px-(--card-spacing)", className)} {...props} />
  );
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn(
        "flex items-center rounded-b-xl border-t bg-muted/50 p-(--card-spacing)",
        className,
      )}
      {...props}
    />
  );
}

export { Card, CardHeader, CardFooter, CardTitle, CardAction, CardDescription, CardContent };
```

## Sheet, ConfirmDialog

- File: `src/components/ui/sheet.tsx`
- Bottom sheet on phones / centered dialog from sm (Base UI Dialog); title and close button stay put, only the body scrolls; ConfirmDialog for destructive confirmation (Base UI AlertDialog).
- Key props: open, onOpenChange, title, description, closeLabel | confirmLabel, cancelLabel, destructive, pending, onConfirm

```tsx
"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "cn";

const backdropClass =
  "fixed inset-0 z-50 min-h-dvh bg-black/30 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 dark:bg-black/60 supports-[-webkit-touch-callout:none]:absolute";

// A bottom sheet on phones and a centered dialog on wider screens
// (docs/DESIGN.md §9).
const popupClass = cn(
  "fixed z-50 flex flex-col gap-4 bg-popover text-popover-foreground shadow-lg outline-none",
  "inset-x-0 bottom-0 max-h-[90dvh] rounded-t-2xl border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]",
  "transition-[translate,opacity] duration-200 ease-out data-ending-style:translate-y-full data-starting-style:translate-y-full",
  "sm:inset-auto sm:top-1/2 sm:left-1/2 sm:w-[28rem] sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:p-5",
  "sm:data-ending-style:opacity-0 sm:data-starting-style:opacity-0",
);

const secondaryButtonClass =
  "inline-flex h-11 items-center justify-center rounded-lg border bg-background px-4 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50";

export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  closeLabel,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  closeLabel: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className={backdropClass} />
        <Dialog.Popup className={cn(popupClass, "overflow-hidden")}>
          <div className="flex shrink-0 items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <Dialog.Title className="text-lg font-semibold text-balance">{title}</Dialog.Title>
              {description && (
                <Dialog.Description className="text-sm text-muted-foreground">
                  {description}
                </Dialog.Description>
              )}
            </div>
            <Dialog.Close
              aria-label={closeLabel}
              className="-mt-1 -mr-1 flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <X aria-hidden className="size-5" />
            </Dialog.Close>
          </div>
          {/* The title and the close button stay in place; only the body
              scrolls, edge to edge, so the scrollbar clears the rounded
              corners. The 1-unit inset keeps focus rings unclipped. */}
          <div className="-mx-4 -my-1 flex min-h-0 flex-col gap-4 overflow-y-auto px-4 py-1 sm:-mx-5 sm:px-5">
            {children}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

// Confirmation for destructive or irreversible actions.
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = false,
  pending = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  pending?: boolean;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={backdropClass} />
        <AlertDialog.Popup className={cn(popupClass, "overflow-y-auto")}>
          <div className="flex flex-col gap-1">
            <AlertDialog.Title className="text-lg font-semibold text-balance">
              {title}
            </AlertDialog.Title>
            {description && (
              <AlertDialog.Description className="text-sm text-muted-foreground">
                {description}
              </AlertDialog.Description>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialog.Close disabled={pending} className={secondaryButtonClass}>
              {cancelLabel}
            </AlertDialog.Close>
            <button
              type="button"
              disabled={pending}
              onClick={onConfirm}
              className={cn(
                "inline-flex h-11 items-center justify-center rounded-lg px-4 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50",
                destructive
                  ? "bg-destructive text-white hover:bg-destructive/90 dark:text-background"
                  : "bg-primary text-primary-foreground hover:bg-primary/90",
              )}
            >
              {confirmLabel}
            </button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
```

## EmptyState, ErrorState

- File: `src/components/shared/states.tsx`
- Dashed box with round icon, title, description, actions.
- Key props: icon, title, description, action

```tsx
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "cn";

// Empty, error, and access states share one layout: icon, title, text, action.
function StateBlock({
  icon: Icon,
  title,
  description,
  action,
  tone,
  role,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  tone: "neutral" | "error";
  role?: "alert" | "status";
  className?: string;
}) {
  return (
    <div
      role={role}
      className={cn(
        "flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center",
        className,
      )}
    >
      <span
        className={cn(
          "flex size-12 items-center justify-center rounded-full",
          tone === "error"
            ? "bg-destructive/10 text-destructive"
            : "bg-accent text-accent-foreground",
        )}
      >
        <Icon aria-hidden className="size-6" />
      </span>
      <div className="flex max-w-sm flex-col gap-1">
        <h2 className="text-lg font-semibold text-balance">{title}</h2>
        {description && <p className="text-muted-foreground">{description}</p>}
      </div>
      {action && <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function EmptyState(props: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return <StateBlock {...props} tone="neutral" />;
}

export function ErrorState(props: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return <StateBlock {...props} tone="error" role="alert" />;
}
```

## UserAvatar, displayName

- File: `src/components/shared/user-avatar.tsx`
- Round avatar: Telegram photo through /_next/image, initials on bg-accent otherwise.
- Key props: name, photoUrl, className

```tsx
import { cn } from "cn";

import { avatarSource } from "@/lib/avatar";

import { AvatarPhoto } from "./avatar-photo";

export function displayName(user: {
  firstName: string | null;
  lastName: string | null;
  username: string | null;
}): string {
  return [user.firstName, user.lastName].filter(Boolean).join(" ") || user.username || "";
}

function initials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "");
  return letters.join("") || "?";
}

// Round avatar: the Telegram photo when there is one (loaded through the image
// optimizer, see src/lib/avatar.ts), otherwise the initials. Decorative: the
// name is always shown next to it.
export function UserAvatar({
  name,
  photoUrl,
  className,
}: {
  name: string;
  photoUrl?: string | null;
  className?: string;
}) {
  const source = avatarSource(photoUrl);
  const letters = initials(name);
  return (
    <span
      aria-hidden
      className={cn(
        "relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent text-sm font-semibold text-accent-foreground select-none",
        className,
      )}
    >
      {source ? <AvatarPhoto key={source.src} source={source} fallback={letters} /> : letters}
    </span>
  );
}
```

## AvatarPhoto

- File: `src/components/shared/avatar-photo.tsx`
- Client part of UserAvatar: next/image fill + fallback to initials on load error.
- Key props: source, fallback

```tsx
"use client";

import Image from "next/image";
import { useState } from "react";

import type { AvatarSource } from "@/lib/avatar";

// The photo fills the round avatar. If it fails to load (an outdated Telegram
// link, no network), the initials are shown instead.
export function AvatarPhoto({ source, fallback }: { source: AvatarSource; fallback: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{fallback}</>;
  return (
    <Image
      src={source.src}
      alt=""
      fill
      sizes="64px"
      unoptimized={source.kind === "inline"}
      className="object-cover"
      onError={() => setFailed(true)}
    />
  );
}
```

## FormError

- File: `src/components/shared/form-error.tsx`
- Localized API error under a form (role=alert).
- Key props: code

```tsx
"use client";

import { useTranslations } from "next-intl";

import type { ClientErrorCode } from "@/lib/api/client";

// Shows a localized message for an API error code next to a form.
export function FormError({ code }: { code: ClientErrorCode | null }) {
  const t = useTranslations("Errors");
  if (!code) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {t(code)}
    </p>
  );
}
```


## InAppBrowserHint

- File: `src/components/shared/in-app-browser-hint.tsx`
- Hint on sign-in screens opened in Telegram's in-app browser: open the page in Safari or Chrome, copy the link.
- Key props: none (detects `window.TelegramWebviewProxy` or a Telegram user agent)

```tsx
"use client";

import { Compass } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isTelegramInAppBrowser } from "@/lib/in-app-browser";

type TelegramWindow = Window & { TelegramWebviewProxy?: unknown };

// The browser never changes while the page is open: nothing to subscribe to.
const subscribe = () => () => {};

function detect(): boolean {
  return isTelegramInAppBrowser({
    hasWebviewProxy: (window as TelegramWindow).TelegramWebviewProxy !== undefined,
    userAgent: navigator.userAgent,
  });
}

// Shown on sign-in screens opened inside Telegram, where Telegram's own
// sign-in page does not complete on iOS. Renders nothing elsewhere (and on
// the server, so hydration matches).
export function InAppBrowserHint() {
  const t = useTranslations("InAppBrowser");
  const inTelegram = useSyncExternalStore(subscribe, detect, () => false);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");

  if (!inTelegram) return null;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopy("copied");
    } catch {
      // Clipboard can be blocked in in-app browsers: show the link instead.
      setCopy("failed");
    }
  }

  return (
    <section
      aria-labelledby="in-app-browser-title"
      className="flex flex-col gap-3 rounded-xl border border-primary/40 bg-accent/40 p-4 text-sm"
    >
      <div className="flex items-start gap-3">
        <Compass aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="flex flex-col gap-1">
          <h2 id="in-app-browser-title" className="font-semibold">
            {t("title")}
          </h2>
          <p className="text-muted-foreground">{t("description")}</p>
        </div>
      </div>
      {copy === "failed" ? (
        <Input
          aria-label={t("linkLabel")}
          className="h-11"
          value={window.location.href}
          readOnly
          onFocus={(event) => event.currentTarget.select()}
        />
      ) : (
        <Button variant="outline" className="h-11" onClick={copyLink}>
          {copy === "copied" ? t("copied") : t("copy")}
        </Button>
      )}
      <p aria-live="polite" className="sr-only">
        {copy === "copied" ? t("copied") : ""}
      </p>
    </section>
  );
}
```

## WishCard

- File: `src/app/(app)/wishlists/wish-card.tsx`
- A wish in the «Вишлист» grid: photo card (4:5), name, price, reservation badge for non-owners.
- Key props: wish, onOpen, muted

```tsx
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
```
