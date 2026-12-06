# Routes

> Superdesign init file for Family Hub. Generated 2026-12-03 from the repository; regenerate when the files below change. Visual rules: `DESIGN.md`; behavior: `docs/DESIGN.md`.

File-based routing (Next.js App Router, `src/app`). Pages in the `(app)` group render inside `AppShell` (`src/app/(app)/layout.tsx`); `/login`, `/onboarding`, `/invite/[token]` use `PublicPageShell`. API routes under `src/app/api/v1` are omitted. Route list and intent: `docs/DESIGN.md` §5.

| URL | Page file | Layout | Summary |
|---|---|---|---|
| `/activity` | `src/app/(app)/activity/page.tsx` | AppShell | «История»: family activity feed with filters and paging. |
| `/calendar/events/[eventId]` | `src/app/(app)/calendar/events/[eventId]/page.tsx` | AppShell | Event page with scope dialogs for recurring events. |
| `/calendar` | `src/app/(app)/calendar/page.tsx` | AppShell | Redirects to «План». |
| `/family` | `src/app/(app)/family/page.tsx` | AppShell | Family members, family settings, invitations. |
| `/finance` | `src/app/(app)/finance/page.tsx` | AppShell | Month summary, charts (Recharts), budgets, categories, expenses. |
| `/inventory/[productId]` | `src/app/(app)/inventory/[productId]/page.tsx` | AppShell | Product: lots (FIFO), use, add lot, recount, write-off, minimum, movement history. |
| `/inventory/expiring` | `src/app/(app)/inventory/expiring/page.tsx` | AppShell | Lots expiring soon or expired. |
| `/inventory` | `src/app/(app)/inventory/page.tsx` | AppShell | Household stock: search, «Мало», expiry badges, «В покупки». |
| `/more` | `src/app/(app)/more/page.tsx` | AppShell | «Ещё»: two-column tiles for secondary sections (phones). |
| `/notes/[noteId]` | `src/app/(app)/notes/[noteId]/page.tsx` | AppShell | Note view and edit. |
| `/notes` | `src/app/(app)/notes/page.tsx` | AppShell | Notes list with search and chips. |
| `/notifications` | `src/app/(app)/notifications/page.tsx` | AppShell | In-app notifications (bell). |
| `/` | `src/app/(app)/page.tsx` | AppShell | «Сегодня»: summary counts, «Важно» (overdue, today, urgent), «Скоро» (14 days of events and birthdays), «Купить» chips, invitation hint; 1/2/3 columns. |
| `/plan` | `src/app/(app)/plan/page.tsx` | AppShell | «План»: feed by day (Просрочено, today, upcoming days, Позже, Без срока) or month grid (`?view=month`); chips Все · Мои · Задачи · События; «Фильтры» sheet. |
| `/profile` | `src/app/(app)/profile/page.tsx` | AppShell | Profile and sign-out. |
| `/reminders` | `src/app/(app)/reminders/page.tsx` | AppShell | Redirects to «План». |
| `/settings` | `src/app/(app)/settings/page.tsx` | AppShell | Theme (Light/Dark/System), notification channels (Telegram, Web Push), «Когда присылать». |
| `/shopping/[listId]` | `src/app/(app)/shopping/[listId]/page.tsx` | AppShell | Flat shopping list: list chips, rows with one-tap «Куплено», collapsed «Куплено и отменено», fixed add field at the bottom, «⋯» actions sheet. |
| `/shopping/catalog` | `src/app/(app)/shopping/catalog/page.tsx` | AppShell | Product catalog of the family: search, categories, edit. |
| `/shopping/history` | `src/app/(app)/shopping/history/page.tsx` | AppShell | Purchase history. |
| `/shopping/lists` | `src/app/(app)/shopping/lists/page.tsx` | AppShell | All lists and the archive. |
| `/shopping` | `src/app/(app)/shopping/page.tsx` | AppShell | Opens the last used shopping list (redirect). |
| `/shopping/templates` | `src/app/(app)/shopping/templates/page.tsx` | AppShell | Shopping templates: create from a list, apply to a list. |
| `/tasks/[taskId]` | `src/app/(app)/tasks/[taskId]/page.tsx` | AppShell | Task page: status actions, edit form, assignees, checklist, comments, recurrence. |
| `/tasks` | `src/app/(app)/tasks/page.tsx` | AppShell | Redirects to «План». |
| `/invite/[token]` | `src/app/invite/[token]/page.tsx` | Root + PublicPageShell | Accept a family invitation. |
| `/login` | `src/app/login/page.tsx` | Root + PublicPageShell | Sign-in with Telegram. |
| `/onboarding` | `src/app/onboarding/page.tsx` | Root + PublicPageShell | Create the first family. |
| `/wishlists/[wishlistId]` | `src/app/(app)/wishlists/[wishlistId]/page.tsx` | AppShell | Вишлист of one person: chips, photo card grid, wish sheet, add form with photo. |
| `/wishlists` | `src/app/(app)/wishlists/page.tsx` | AppShell | Opens the user’s own wishlist. |

Other app files: `src/app/(app)/error.tsx` (error boundary), `src/app/not-found.tsx` (Russian 404), `src/app/manifest.ts` (PWA manifest), `public/sw.js` (service worker, offline page).
