# Extractable components

> Superdesign init file for Family Hub. Written 2026-12-03 from the repository; update when the files below change. Visual rules: `DESIGN.md`; behavior: `docs/DESIGN.md`. Full source: `layouts.md` and `components.md`.

All labels are Russian and come from `messages/ru.json`; keep them as hardcoded text in drafts, never as English placeholders.

## Layout components (appear on most pages)

## Sidebar

- Source: `src/components/app-shell/app-shell.tsx` (`aside`), `src/components/app-shell/navigation.tsx` (`SidebarNavView`)
- Category: layout
- Description: Desktop (`md`+) 256 px sidebar: brand, notification bell, family switcher, «Добавить» button, primary and «Ещё» sections, account link.
- Extractable props: activeItem (string: "home" | "shopping" | "plan" | "inventory" | "finance" | "notes" | "activity" | "family" | "settings", default: "home"), unreadCount (number, default: 0), familyName (string, default: "Семья")
- Hardcoded: section labels (Сегодня, Покупки, План, Запасы, Финансы, Заметки, История, Семья, Настройки), lucide icons (Sun, ShoppingCart, CalendarCheck, Package, Wallet, NotebookPen, History, Users, Settings), group label «Ещё», all CSS

## TopBar

- Source: `src/components/app-shell/app-shell.tsx` (phone `header`)
- Category: layout
- Description: Phone sticky top bar: compact brand mark, family name, bell, avatar; translucent background with blur.
- Extractable props: unreadCount (number, default: 0), familyName (string, default: "Семья")
- Hardcoded: Leaf brand icon, Bell icon, avatar initials, all CSS

## BottomNav

- Source: `src/components/app-shell/navigation.tsx` (`MobileNavView`), `src/components/quick-add/quick-add-context.tsx` (`QuickAddNavButton`)
- Category: layout
- Description: Phone fixed 5-column bar: Сегодня · Покупки · round «＋» · План · Ещё; active item has a green pill behind the icon.
- Extractable props: activeItem (string: "home" | "shopping" | "plan" | "more", default: "home")
- Hardcoded: labels, icons (Sun, ShoppingCart, Plus, CalendarCheck, Ellipsis), safe-area padding, all CSS

## PageHeader

- Source: `src/components/shared/page-shell.tsx` (`PageHeader`, `PageShell`)
- Category: layout
- Description: Page frame (`max-w-3xl`, 16/32 px gutters) with optional back link, h1, and actions on the right.
- Extractable props: showBack (boolean, default: false), showActions (boolean, default: false)
- Hardcoded: title text, back link text, all CSS

## Basic components (used across pages)

## Button

- Source: `src/components/ui/button.tsx`
- Category: basic
- Description: Primary (green), outline, secondary, ghost, soft destructive, link; 44 px tall in app screens.
- Extractable props: variant (string, default: "default"), disabled (boolean, default: false)
- Hardcoded: label text, icons, all CSS

## Input

- Source: `src/components/ui/input.tsx` with `src/components/ui/label.tsx`
- Category: basic
- Description: Labeled text field, 44 px tall, red border and message below on error.
- Extractable props: invalid (boolean, default: false), disabled (boolean, default: false)
- Hardcoded: label, placeholder, error text, all CSS

## RowList

- Source: pattern used in `src/app/(app)/inventory/inventory-view.tsx`, `src/app/(app)/notifications/notifications-view.tsx`, `src/app/(app)/plan/plan-view.tsx`, `src/app/(app)/finance/finance-view.tsx`
- Category: basic
- Description: Bordered `rounded-xl` card with divided rows; each row ≥ 44 px with title, muted meta line, and a trailing badge or action.
- Extractable props: none
- Hardcoded: rows, all CSS

## TaskRow

- Source: `src/app/(app)/plan/plan-rows.tsx`
- Category: basic
- Description: Plan/task row with the completion circle on the left (ring color by priority), title, and a muted meta line: due time, assignee names, checklist and comment counts.
- Extractable props: priority (string: "LOW" | "MEDIUM" | "HIGH" | "URGENT", default: "MEDIUM"), overdue (boolean, default: false)
- Hardcoded: Check, ListChecks, MessageSquare icons, all CSS

## Chip

- Source: inline in `src/app/(app)/plan/plan-view.tsx` and `src/app/(app)/shopping/[listId]/list-view.tsx`
- Category: basic
- Description: Rounded filter or list-switch chip; selected chip is solid green, others outlined with muted text; optional count.
- Extractable props: selected (boolean, default: false), count (number, default: 0)
- Hardcoded: label, all CSS

## StatusBadge

- Source: `src/app/(app)/inventory/inventory-shared.tsx` (`ExpiryBadge`, `LowStockBadge`)
- Category: basic
- Description: Small rounded pill with text: expired (soft red), expiring soon / low stock (soft `warning`), ok (muted).
- Extractable props: tone (string: "error" | "warning" | "neutral", default: "neutral")
- Hardcoded: label text, all CSS

## Sheet

- Source: `src/components/ui/sheet.tsx` (`Sheet`, `ConfirmDialog`)
- Category: basic
- Description: Bottom sheet on phones (rounded top, drag-free, close button), centered dialog from 640 px; the title and close button stay put while the body scrolls; confirm variant with stacked buttons.
- Extractable props: destructive (boolean, default: false)
- Hardcoded: title, description, button labels, X icon, all CSS

## EmptyState

- Source: `src/components/shared/states.tsx` (`EmptyState`, `ErrorState`)
- Category: basic
- Description: Dashed box with a round icon, title, description, and actions; error tone uses soft red.
- Extractable props: tone (string: "neutral" | "error", default: "neutral")
- Hardcoded: icon, texts, all CSS

## UserAvatar

- Source: `src/components/shared/user-avatar.tsx`
- Category: basic
- Description: Round avatar: the Telegram photo (cropped to the circle), or initials on the soft green accent.
- Extractable props: none
- Hardcoded: initials, all CSS

## NotificationBell

- Source: `src/components/app-shell/notification-bell.tsx`
- Category: basic
- Description: 44 px round icon link with a red unread count badge.
- Extractable props: badgeCount (number, default: 0)
- Hardcoded: Bell icon, all CSS
