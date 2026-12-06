# Family Hub Design Language

> A Russian-language PWA where a family shares shopping lists, household stock, plans, finances, and notes — used mostly on phones, in short sessions, one hand busy.

This file describes the **visual language** of the implemented product. It was extracted from the code (`/map-design`, 2026-12-03) and is read by design tools (design-superpowers, Superdesign, ui-ux-pro-max) and by agents before any UI work.

| Question | Source of truth |
|---|---|
| Behavior, screens, routes, flows, required states, copy rules | [`docs/DESIGN.md`](docs/DESIGN.md) |
| Token values (colors, radius, fonts) | [`src/app/globals.css`](src/app/globals.css), [`src/app/layout.tsx`](src/app/layout.tsx) |
| Visual language, component conventions, invariants | this file |

If this file and `globals.css` disagree on a value, `globals.css` wins and this file must be updated. If this file and `docs/DESIGN.md` disagree on behavior, `docs/DESIGN.md` wins.

---

## 1. Visual Theme

**Theme statement:** calm, warm, practical — a household notebook, not a dashboard.

**Character:** Neutral warm surfaces (off-white paper in light, deep graphite in dark) carry content; a single muted green is the only brand color and marks the current place and the primary action. Screens lead with content rows, not decoration: short headings, thin borders, almost no shadows, no gradients. It should feel quiet enough to open ten times a day.

**References (observed in the code):**
- shadcn/ui, style `base-nova` on Base UI primitives — structure of buttons, inputs, cards.
- Apple Reminders / Things 3 — dense row lists with a completion circle on the left.
- Material 3 navigation bar — pill indicator behind the active icon in the mobile bottom bar.

---

## 2. Color Palette

All colors are semantic CSS variables in OKLCH (`src/app/globals.css`), exposed to Tailwind as `bg-*`, `text-*`, `border-*`. Hex values are sRGB approximations for tools that cannot read OKLCH. `Used` counts class occurrences in `src/**/*.tsx` (with any opacity modifier).

### Neutrals (warm hue ~85 in light, olive-graphite hue ~120 in dark)

| Token | Light | Dark | Usage | Used |
|---|---|---|---|---|
| `background` | `oklch(0.975 0.006 85)` ≈ `#f9f6f2` | `oklch(0.2 0.005 120)` ≈ `#161614` | Page background, sticky bars (at 95% + blur) | 18 |
| `card` / `popover` | `oklch(0.995 0.003 85)` ≈ `#fefdfb` | `oklch(0.245 0.006 120)` ≈ `#20211e` | Row lists, cards, sheets, dialogs | 31 |
| `sidebar` | `oklch(0.96 0.007 85)` ≈ `#f4f1ed` | `oklch(0.225 0.006 120)` ≈ `#1b1c19` | Desktop sidebar | 1 |
| `muted` | `oklch(0.94 0.008 85)` ≈ `#eeebe5` | `oklch(0.3 0.006 120)` ≈ `#2d2e2b` | Hover fill, skeletons, segmented control track | 48 |
| `secondary` | `oklch(0.94 0.01 85)` ≈ `#eeebe4` | `oklch(0.3 0.006 120)` ≈ `#2d2e2b` | Secondary button | 2 |
| `border` / `input` | `oklch(0.89 0.01 85)` ≈ `#dedad3` | white 10% / 15% | Hairlines, dividers, input outlines | 10 |
| `muted-foreground` | `oklch(0.47 0.01 260)` ≈ `#585b61` | `oklch(0.72 0.008 85)` ≈ `#a7a49f` | Meta text, helper text, inactive nav | 200 |
| `foreground` | `oklch(0.25 0.008 260)` ≈ `#1f2226` | `oklch(0.93 0.006 85)` ≈ `#eae8e3` | Primary text (graphite, slightly cool) | 25 |

### Brand (muted green, hue 150)

| Token | Light | Dark | Usage | Used |
|---|---|---|---|---|
| `primary` | `oklch(0.48 0.07 150)` ≈ `#3f6948` | `oklch(0.72 0.07 150)` ≈ `#85b18e` | Primary action, active nav text, brand mark, links | 63 |
| `primary-foreground` | ≈ `#f8fbf8` | ≈ `#101911` | Text/icons on `primary` | 12 |
| `accent` | `oklch(0.93 0.025 150)` ≈ `#ddeddf` | `oklch(0.32 0.03 150)` ≈ `#28372b` | Active nav pill, avatars, neutral state icons | 11 |
| `accent-foreground` | ≈ `#1f3423` | ≈ `#d1e4d4` | Text/icons on `accent` | 5 |
| `ring` | ≈ `#628c6a` | ≈ `#678b6d` | Focus ring (always at 50%: `ring-ring/50`) | 57 |

### Semantic

| Role | Light | Dark | Status |
|---|---|---|---|
| Error / destructive | `destructive` `oklch(0.55 0.2 27)` ≈ `#cc2827` | `oklch(0.7 0.17 25)` ≈ `#f66d67` | Token. Soft form `bg-destructive/10 text-destructive`; solid form only in a destructive confirm button. |
| Success | `primary` / `accent` | same | No dedicated token; confirmations are text («Сохранено») plus the brand color. |
| Warning | `warning` `oklch(0.666 0.179 58.3)` ≈ `#e17100` | `oklch(0.769 0.188 70.1)` ≈ `#fe9a00` | Attention: «Скоро истекает», «Мало», high priority, the warning chip on «Сегодня». Dots, rings, soft tint `bg-warning/15`. |
| Warning text | `warning-foreground` `oklch(0.473 0.137 46.2)` ≈ `#973c00` | `oklch(0.879 0.169 91.6)` ≈ `#ffd230` | Text and icons in the warning tone, on surfaces and on `bg-warning/15` (not on solid `bg-warning`). |
| Info | `info` `oklch(0.588 0.158 242)` ≈ `#0084d1` | `oklch(0.685 0.169 237.3)` ≈ `#00a6f4` | Reminders (dots in the month grid). |

### Category

| Token | Light | Dark | Usage |
|---|---|---|---|
| `birthday` | `oklch(0.666 0.179 58.3)` ≈ `#e17100` | `oklch(0.769 0.188 70.1)` ≈ `#fe9a00` | Birthdays: cake icon, dot, bar. Same values as `warning` today, but a separate token so either can change alone. |

Light values of `warning`, `info`, and `birthday` are one step darker than the dark ones so dots and rings keep 3:1 against `card`.

### Data visualization

`chart-1` … `chart-5` (green 150, blue 230, ochre 70, violet 320, terracotta 30); dark variants are lighter at the same hues. Used by Recharts in `src/app/(app)/finance/charts.tsx`.

### Contrast (WCAG 2.1, computed from the tokens)

| Pair | Light | Dark |
|---|---|---|
| `foreground` on `background` | 14.9 | 14.7 |
| `muted-foreground` on `card` | 6.7 | 6.5 |
| `primary-foreground` on `primary` | 6.1 | 7.5 |
| `primary` on `card` | 6.2 | 6.7 |
| `accent-foreground` on `accent` | 11.0 | 9.4 |
| `destructive` on `card` | 5.3 | 5.6 |
| `warning-foreground` on `bg-warning/15` over `card` | 6.0 | 8.5 |
| `warning` / `birthday` on `card` (graphics) | 3.2 | 7.6 |
| `info` on `card` (graphics) | 4.0 | 6.0 |

Text pairs pass AA for normal text (4.5:1); graphic colors (dots, rings, icons) pass 3:1. Any new token pair must too.

---

## 3. Typography

**Font families** (self-hosted by `next/font/google`, subsets `latin` + `cyrillic`; nothing to install):
- Sans (UI, body, headings): **Geist** — `var(--font-sans)`, then the next/font metric-matched fallback, then `ui-sans-serif, system-ui, sans-serif`. `--font-heading` is the same family.
- Mono: **Geist Mono** — `var(--font-mono)`; not used in product screens yet.

**Weights:** 400 (body), 500 (`font-medium`: labels, buttons, nav, chips — 81 uses), 600 (`font-semibold`: headings, names, counts — 58 uses). 700 is not used.

**Type scale** — Tailwind v4 defaults, ad-hoc (ratio ~1.125–1.25). `Used` = occurrences of the class.

| Token | Size / line height | Weight | Role | Used |
|---|---|---|---|---|
| `text-[11px]` | 11 / 1 | 500 | Mobile bottom-bar labels, unread badge count | 3 |
| `text-xs` | 12 / 16 | 400–500 | Meta, badges, captions, group labels | 57 |
| `text-sm` | 14 / 20 | 400–500 | **Default UI text**: rows, cards, buttons, labels, descriptions | 199 |
| `text-base` | 16 / 24 | 400–600 | Inputs on phones (prevents iOS zoom), section headings (h2), brand name | 67 |
| `text-lg` | 18 / 28 | 600 | Sheet and dialog titles, empty-state titles, month name | 15 |
| `text-xl` | 20 / 28 | 600 | Page title (h1) on phones | 3 |
| `text-2xl` | 24 / 32 | 600 | Page title (h1) from `md`, public pages | 10 |
| `text-3xl` | 30 / 36 | 600 | Key figures (finance totals) | 2 |

Heading pattern: h1 `text-xl md:text-2xl font-semibold tracking-tight text-balance`; h2 `text-base font-semibold`. Numbers that change or align use `tabular-nums`.

---

## 4. Components

Primitives live in `src/components/ui`, shared pieces in `src/components/shared` and `src/components/app-shell`; screen-specific composites live next to their routes in `src/app/(app)/**`. The planned component list is in `docs/DESIGN.md` §8.

| Component | Level | Purpose | Key variants / notes |
|---|---|---|---|
| `Button` (`ui/button.tsx`) | Primitive | Actions | `default`, `outline`, `secondary`, `ghost`, `destructive` (soft red), `link`. Sizes: `default` 44 px, `lg` 48 px, `icon` 44 px, `icon-lg` 48 px; compact `xs` 24 px, `sm` 28 px, `icon-xs`, `icon-sm` only next to a larger tap target. |
| `Input` (`ui/input.tsx`) | Primitive | Text entry | 44 px tall; `text-base` on phones, `md:text-sm`; `aria-invalid` gives a red border + ring. Date and time fields drop the native iOS look (`appearance: none` under `@supports (-webkit-touch-callout: none)`, value aligned to the start), so they fit their column in date | time rows; the system picker still opens. |
| `Label` (`ui/label.tsx`) | Primitive | Field label | `text-sm font-medium`. |
| Native `select` | Primitive | Choice on touch devices | `h-11 rounded-lg border-input` + chevron icon (e.g. `FamilySwitcher`). |
| Badge / pill | Primitive | Status: expiry, low stock, priority | `rounded-full px-2 py-0.5 text-xs font-medium`; tones: `bg-destructive/10 text-destructive`, `bg-warning/15 text-warning-foreground`, neutral `bg-muted`. Text always present — never color alone. |
| Chip | Primitive | Filters, list switcher, suggestions | `min-h-9`/`min-h-10 rounded-full border px-3(.5) text-sm font-medium`; selected = `border-primary bg-primary text-primary-foreground` with `aria-pressed`/`aria-current`; unselected = `bg-background text-muted-foreground`. |
| Completion circle | Primitive | Complete a task from a row | 44 px hit area, 22 px ring; ring color encodes priority (`destructive` / `warning` / `primary`) plus a text label elsewhere in the row. |
| `UserAvatar` | Primitive | Member identity | Round, `size-9` by default. Shows the Telegram photo (through `/_next/image`, `object-cover`) and falls back to initials on `bg-accent` when there is no photo or it fails to load. Used in the shell, profile, family members, task assignees and comments. |
| `Card` (`ui/card.tsx`) | Component | Grouped content | `rounded-xl bg-card ring-1 ring-foreground/10`, sizes `default`/`sm`; header/title/description/action/footer slots. |
| Row list | Pattern | The main content form | `ul.divide-y.overflow-hidden.rounded-xl.border.bg-card`; rows ≥ 44 px, title `text-sm font-medium`, meta `text-xs text-muted-foreground`. Used on almost every screen. |
| `Sheet` (`ui/sheet.tsx`) | Component | Forms and secondary actions | Bottom sheet on phones (`rounded-t-2xl`, max 90 dvh, safe-area padding), centered 28 rem dialog from `sm`. The title and close button stay put; only the body scrolls, edge to edge, so the scrollbar never runs into the rounded corners. |
| `ConfirmDialog` (`ui/sheet.tsx`) | Component | Destructive / irreversible confirmation | Same frame as `Sheet`; buttons stack reversed on phones; destructive confirm is solid red. |
| `EmptyState` / `ErrorState` (`shared/states.tsx`) | Component | Empty, error, access states | Dashed `rounded-xl` box, 48 px round icon (`accent` or soft destructive), title, text, actions. |
| `LoadingState` | Component | Loading | Two `bg-muted animate-pulse rounded-xl` blocks + `sr-only` label. |
| `PageShell` / `PageHeader` (`shared/page-shell.tsx`) | Template | Page frame | Optional back link, h1, optional actions; content column `max-w-3xl`. `PublicPageShell` for login/onboarding/invite (`max-w-xl`). |
| `InAppBrowserHint` (`shared/in-app-browser-hint.tsx`) | Component | Sign-in opened inside Telegram | `rounded-xl border border-primary/40 bg-accent/40 p-4 text-sm`; `Compass` icon in `text-primary`, `h2` title, muted text, full-width outline «Скопировать ссылку». Renders only in Telegram's in-app browser. |
| `WishCard` (`wishlists/wish-card.tsx`) | Component | A wish in the «Вишлист» grid | The photo is the card: `aspect-[4/5] rounded-xl border bg-muted` thumb with `object-cover` (or a `Gift` icon and «Без фото»); below it the name (`line-clamp-2 text-sm font-medium`) and price (`text-sm text-muted-foreground tabular-nums`). Reservation badge for non-owners: `bg-background/90 rounded-full text-xs` pinned to the photo's bottom edge. No hover motion. |
| Photo field (`wishlists/wish-form.tsx`) | Pattern | Add or replace a photo in a form | Empty: dashed `aspect-[4/5] w-28 rounded-xl` button with `ImagePlus` in `text-primary`; filled: the preview at the same size with «Заменить» (outline) and «Убрать» (ghost) beside it. |
| `BarcodeScannerSheet` (`components/inventory/barcode-scanner.tsx`) | Component | Scan a product barcode | `Sheet` with a black `aspect-[4/3] rounded-xl` video, a white `border-2 rounded-lg` frame over a 35 % dark veil, a centered muted status line, and «Цифры штрихкода» + outline «Найти» below. Camera errors replace the video with plain text. |
| Barcode chip | Pattern | The code a form will remember | `rounded-full bg-accent text-accent-foreground text-xs tabular-nums` «Штрихкод …» with a 28 px round ✕; a muted status note beside it. |
| `FormError` | Component | API error under a form | `role="alert" text-sm text-destructive`, localized by error code. |
| `AppShell` | Template | Signed-in frame | Desktop: 256 px sidebar (brand, bell, family switcher, «Добавить», nav, account). Phone: sticky top bar + fixed bottom bar with central «＋». |
| Bottom navigation | Pattern | Phone navigation | 5 columns, 64 px tall, active = `text-primary` + `bg-accent` pill (48×28) + stroke 2.25. |
| Quick-add «＋» | Pattern | Add from anywhere | 48 px round `bg-primary` button with `shadow-sm`; opens a `Sheet`. |
| Fixed add field | Pattern | Add shopping items in thumb reach | Sticky above the bottom bar, `bg-background/95 backdrop-blur border-t`. |
| Segmented control | Pattern | View switch (Plan: feed / month) | `bg-muted` track, selected segment `bg-background shadow-sm`. |
| Month grid | Pattern | Calendar month | 7 columns in a bordered card; dots on phones, titles on wider screens. |
| Toast (`shared/undo-toast.tsx`) | Component | «Отменить» after deleting or buying | One at a time, `bg-foreground text-background rounded-xl shadow-lg`, above the bottom navigation; «Отменить» + ✕; 5–6 s, paused while a field inside has focus; a newer toast commits the previous one. Deletions are sent when it closes. |
| `SwipeRow` (`shared/swipe-row.tsx`) | Pattern | Swipe left to delete (touch) | Row slides over a `bg-destructive` layer with «Удалить»; past 35 % of the width it deletes (with the undo toast). Mouse users use the item sheet or selection. |

---

## 5. Layout

**Base unit:** 4 px (Tailwind `--spacing: 0.25rem`). Most used steps: `gap-2` 8 px (134), `gap-1.5` 6 px (95), `px-4` 16 px (88), `gap-3` 12 px (76), `gap-1` 4 px (49), `gap-4` 16 px (23), `gap-6` 24 px.

**Spacing roles:** xs 4 px (icon–text), sm 6–8 px (inside rows and chips), md 12 px (between controls), lg 16 px (page gutter on phones, between blocks), xl 24 px (between blocks from `md`), 2xl 32 px (page gutter from `md`).

**Containers:**
| Frame | Width | Padding |
|---|---|---|
| Regular page (`PageShell`) | `max-w-3xl` (768 px), centered | `px-4 py-4`, `md:px-8 md:py-8`; vertical gap `gap-4` → `md:gap-6` |
| «Сегодня» | `max-w-6xl` (1152 px), 1 / 2 / 3 columns | same |
| Public pages | `max-w-xl` (576 px) | `px-4 py-5`, `md:py-10` |
| Sidebar | 256 px fixed | `p-3` |

**Grid:** no global column grid; layouts are flex columns plus local grids (`sm:grid-cols-2`, `lg:grid-cols-3`, 7-column month).

**Radius** (`--radius: 0.75rem`): `rounded-full` (49 — chips, pills, avatars, icon buttons), `rounded-lg` 12 px (43 — buttons, inputs, nav items), `rounded-xl` ≈ 17 px (40 — cards, row lists, state boxes), `rounded-2xl` ≈ 22 px (sheets, dialogs).

**Density:** compact. Rows instead of large cards, short headings without subtitles, secondary filters in a sheet, secondary actions in «⋯» (`docs/DESIGN.md` §4 «Density»).

---

## 6. Depth

Depth comes from surface color and hairlines, not shadows.

| Level | Treatment | Used for |
|---|---|---|
| 0 — Page | `bg-background` | Page canvas |
| 1 — Surface | `bg-card` + `border` or `ring-1 ring-foreground/10`, no shadow | Row lists, cards, month grid |
| 2 — Sticky chrome | `bg-background/95` + `backdrop-blur` + `border-b`/`border-t` | Phone top bar, bottom bar, fixed add field |
| 3 — Raised control | `shadow-sm` | Quick-add «＋», selected segment |
| 4 — Overlay | `bg-popover` + `shadow-lg`, backdrop `black/30` (dark `black/60`) | Sheets, dialogs |

**Layering (z-index):** content 0 · fixed add field `z-20` · phone top bar `z-30` · bottom navigation `z-40` · backdrop, sheet, dialog, skip link `z-50`.

**Scrollbars:** one global rule in `globals.css` makes every scrollbar thin, with a `muted-foreground` 40 % thumb on a transparent track (no arrow buttons, no grey gutter) in both themes. Touch devices keep their native overlay scrollbars. Horizontal chip rows (summary on «Сегодня», list switcher, add-field suggestions, «План» chips, note tags) add `scrollbar-none`: they scroll by touch, trackpad, Shift + wheel, and keyboard focus, and the cut-off last chip shows there is more. Do not add other per-component scrollbar styles or `::-webkit-scrollbar` rules.

---

## 7. Do's and Don'ts

### Do
- Take every color from the semantic tokens; add a new token pair to `globals.css` (light **and** dark) before using a new color.
- Make every tappable control at least 44×44 px: `Button` and `Input` are 44 px by default; custom controls use `h-11`/`min-h-11`/`size-11`. Existing `h-11` classes on `Button`/`Input` are now redundant and can be dropped when a file is edited anyway.
- Put lists in the row-list pattern (`divide-y rounded-xl border bg-card`) before reaching for cards.
- Show focus with `focus-visible:ring-3 focus-visible:ring-ring/50` on every custom interactive element.
- Use the soft destructive style (`bg-destructive/10 text-destructive`) for delete actions in menus and rows; the solid red is reserved for the final confirm.
- Use `Sheet` for forms and secondary actions on phones; respect `env(safe-area-inset-*)` on anything fixed to an edge.
- Pair every status color with text or an icon (expiry badge, priority, overdue).

### Don't
- No raw palette colors (`amber-*`, `sky-*`, hex) in components — use `warning`, `info`, `birthday`, or add a token. Hex is allowed only where CSS variables cannot reach: `themeColor` in `src/app/layout.tsx`, `src/app/manifest.ts`, the self-contained offline page `src/app/offline/route.ts`, and the icons.
- No gradients, glassmorphism, glow, or decorative illustrations; blur is only for sticky chrome.
- No second accent color or brand hue; green stays the only brand color.
- No shadows on cards or rows; no `font-bold`; no new font families.
- No English, placeholder, or invented content in the UI — all copy comes from `messages/ru.json` (see §11).
- No modal for a simple action, and no full-screen takeovers on desktop.

---

## 8. Responsive

**Strategy:** mobile-first, supported from 320 px, no page-level horizontal scroll. Tailwind default breakpoints: `sm` 640 px, `md` 768 px, `lg` 1024 px.

| Element | Phone (< 768) | `sm` 640 | `md` 768+ | `lg` 1024+ |
|---|---|---|---|---|
| Navigation | Sticky top bar (brand, family, bell, avatar) + fixed bottom bar with «＋» | — | 256 px sidebar; bars hidden | — |
| Sheet / dialog | Bottom sheet, full width | Centered 28 rem dialog | — | — |
| Page gutter | 16 px | — | 32 px | — |
| Page title | 20 px | — | 24 px | — |
| Inputs | 16 px text | — | 14 px text | — |
| «Сегодня» | 1 column | — | 2 columns | 3 columns |
| Month grid | Dots | — | Titles | — |
| Bottom padding of `main` | 64 px + safe area (clears the bottom bar) | — | 0 | — |

---

## 9. Agent Prompt Guide

**Before any UI work:** read this file, `docs/DESIGN.md` (behavior and screens), and the existing component you are about to extend. Prefer existing components (§4) and the row-list pattern over new ones.

**Invariants — do not change without updating this file and asking the owner:**
- One brand hue (green, OKLCH hue 150); neutrals stay warm. Light, Dark, and System themes are all required.
- Colors only through tokens from `src/app/globals.css`; components never hardcode colors.
- Geist (with Cyrillic) is the only UI family; weights 400/500/600.
- Touch targets ≥ 44 px; supported width ≥ 320 px; `prefers-reduced-motion` respected.
- All user-facing text is Russian, from the localization layer (`messages/ru.json` via `next-intl`), never inline literals.
- Primitives are shadcn `base-nova` on `@base-ui/react`; icons are `lucide-react` (`size-4` in controls, `size-5` in navigation and icon buttons; navigation strokes 1.75, 2.25 when active), decorative icons carry `aria-hidden`.

**Open questions / known gaps (ask, don't fill silently):**
- The comment actions «Изменить» / «Удалить» on the task page (`src/app/(app)/tasks/[taskId]/task-view.tsx`) are 36 px tall — a deliberate compact exception to the 44 px target, pending an owner decision.
- The brand green in the icons, `src/app/icon.svg`, the manifest `theme_color`, and the offline page button is `#3f6b4e`, not exactly the `primary` token (≈ `#3f6948`); changing it means regenerating the PNG icons (`scripts/generate-icons.mjs`).
- No toast component; no menu primitive (the «⋯» actions open a `Sheet`).
- Telegram photos appear only for users who signed in with Telegram; the development login stores no photo (seeded test members get generated inline avatars).

---

## 10. Motion

**Durations:** 150 ms (color transitions, backdrop fade), 200 ms (sheet slide/fade). **Easing:** `ease-out` for entrances; Tailwind default for color transitions.

**Signature transitions:** sheet slides up from the bottom on phones and fades on wider screens; backdrop fades; buttons move down 1 px while pressed; skeletons pulse; hover changes only background color.

**Reduced motion:** a global rule in `globals.css` cuts animations and transitions to 0.01 ms and disables smooth scrolling. Animate only `transform` and `opacity`.

---

## 11. Voice & Tone

**Voice:** calm, plain, helpful — a family member leaving a note, not a system talking.

**Terminology:** section names are fixed by `docs/DESIGN.md` §4 — «Сегодня», «Покупки», «План», «Запасы», «Финансы», «Заметки», «История», «Семья», «Настройки», «Ещё».

| Use | Avoid |
|---|---|
| «Покупки», «Запасы», «План» | English or technical labels: «Dashboard», «Inventory», «Task», «Item» |
| «Куплено», «Сделано» | Status codes or enum values (`PURCHASED`, `DONE`) |
| «Не найдено или у вас нет доступа.» | Raw errors, HTTP codes, stack traces |

**Microcopy:** sentence case; buttons are verbs in the infinitive («Сохранить», «Добавить», «Удалить»); progress uses the ellipsis character («Загрузка…», «Сохранение…»); quotes are «ёлочки», never "straight"; «ё» is written; errors say what happened and what to do («Данные изменились. Обновите страницу и попробуйте снова.»); exclamation marks are rare. Names in notifications avoid verbs so no grammatical gender is needed (`docs/DESIGN.md` §7).
