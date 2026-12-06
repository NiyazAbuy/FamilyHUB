# Development Plan — Family Hub

## Working principle

Build the application in small, verifiable phases. Each phase must produce a working vertical slice, tests, and updated documentation. Do not create every screen as a static mockup or integrate every external service at once.

Claude Code must communicate all plans and reports to the project owner in Russian, even though this document is in English.

## Phase 0 — Repository audit and project setup

Tasks:
- inspect the current repository and existing code;
- initialize Next.js if no application exists;
- configure TypeScript strict mode, linting, and formatting;
- configure Tailwind and base UI primitives;
- add `.env.example`;
- add a health endpoint;
- configure Vitest and Playwright;
- prepare README and project documentation.

Acceptance:
- application starts locally;
- lint, typecheck, and baseline tests pass;
- no secrets are committed;
- README explains local setup.

Status: implemented; awaiting owner review. Verified: `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm test` (unit), `npm run test:e2e` (production build; desktop and 320 px viewports).

### Phase 0 — detailed implementation plan (approved)

Audit result: the repository contained documentation only (no application code, no commits). Local environment: Node.js 22, npm 10. Docker, Supabase CLI, Vercel CLI, and `gh` are not installed (not required for Phase 0).

Agreed choices:
- package manager: npm (`package-lock.json` committed);
- localization: `next-intl` set up in Phase 0, `ru` default, no locale prefix in URLs, ready for `en`;
- CI: GitHub Actions runs lint, typecheck, unit tests, build, and E2E;
- the duplicate documentation archive is removed from the repository root.

Steps:
1. Repository hygiene: `.gitignore` (all `.env*` except `.env.example`), `.gitattributes` (LF line endings), `.editorconfig`, `.nvmrc` (Node 22).
2. Scaffold Next.js (App Router, TypeScript, `src/` directory) without overwriting `docs/`, `CLAUDE.md`, or `README.md`.
3. TypeScript `strict: true` plus `noUncheckedIndexedAccess`.
4. ESLint flat config (`eslint-config-next`), Prettier with the Tailwind plugin. Scripts: `dev`, `build`, `start`, `lint`, `typecheck`, `format`, `format:check`, `test`, `test:e2e`.
5. Tailwind CSS v4 and shadcn/ui with design tokens as CSS variables for light and dark themes (per `DESIGN.md`); base primitives only. The theme switcher was added in Phase 3.
6. Localization: `next-intl`, `src/i18n/`, `messages/ru.json`. No user-facing strings hardcoded in components.
7. Folder structure per `ARCHITECTURE.md`, created only where code exists.
8. Server-only environment validation with Zod (`src/server/env.ts`) and `.env.example`.
9. `GET /api/v1/health` using the API response envelope from `API.md` (database check added in Phase 1).
10. Minimal Russian start page without pretend-working features.
11. Tests: Vitest (health handler, env validation, response helpers); Playwright (Russian start page, health endpoint, no horizontal overflow at 320 px).
12. README with local setup instructions.
13. Verification: lint, typecheck, unit tests, production build, E2E.

Open issues carried into later phases (require decisions before the relevant phase):
- ~~Supabase RLS/Realtime authorization with application-managed sessions.~~ Resolved: self-hosting approved; realtime uses SSE + `LISTEN/NOTIFY` behind server-side membership checks (`ARCHITECTURE.md` sections 2.1 and 7).
- ~~`inventory_movements` idempotency~~ Resolved in Phase 5: `inventory_operations` owns the key.
- ~~Inventory units~~ Resolved in Phase 5: one stock unit per product, no conversion.
- ~~Duplicate recurrence models; undefined recurring-task instance generation~~ Resolved in Phase 6 for tasks (series + instances created on close). Recurrence exceptions for calendar events remain for Phase 7.
- Missing tables: ~~in-app notification inbox~~ (`notifications`, Phase 7), ~~processed Telegram `update_id`s~~ (`telegram_updates`, Phase 8). OIDC `state`/`nonce`/PKCE verifier storage (proposed: signed short-lived HttpOnly cookie).
- Missing columns: ~~`shopping_items` category (FR-SHOP-03)~~ added in Phase 4; ~~note category (FR-NOTE-02)~~ covered by tags (Phase 9).
- Private records with `family_id = NULL`: resolved for tasks in Phase 6 (private tasks keep `family_id`, visible to the creator only); apply the same rule to later modules.
- ~~Child tables without `family_id`~~ Task child tables carry `family_id` since Phase 6. Originally: child tables without `family_id` complicate realtime event routing and same-family checks. Shopping tables (including template items) use `family_id` with composite foreign keys since Phase 4; apply the same pattern to later modules.
- Same-family composite foreign keys need `UNIQUE (id, family_id)` on parent tables; soft-deleted tables need partial unique indexes.
- ~~Multi-currency finance summaries and overlapping budgets~~ Resolved in Phase 9: family currency without conversion, monthly budgets.
- Recipient of reminders with `user_id = NULL`; voluntary leaving a family and reassignment of tasks.
- ~~Append-only activity log~~ Implemented in Phase 9 (`REVOKE UPDATE, DELETE, TRUNCATE` for the application role).
- API family context is passed inconsistently (`?familyId=` vs none); choose one convention.
- Telegram OIDC (`https://oauth.telegram.org`, code flow + PKCE, RS256, `aud` = bot ID) requires an HTTPS redirect URI registered in @BotFather; local testing likely needs a tunnel.
- Web Push on iOS requires an installed PWA.
- Hosting decided: self-hosted VPS in the Netherlands (Docker Compose). After provisioning, verify that the server IP is reachable from Russian networks.
- Local database for Phase 1 decided: PostgreSQL in Docker on the developer machine (Docker Desktop must be installed).

## Phase 1 — Database and server foundation

Tasks:
- add `compose.yaml` for local development with PostgreSQL (pinned major version) and a named volume;
- configure database roles: migration role and least-privilege application role;
- add Drizzle schema and migrations for users, sessions, families, memberships, and invitations;
- implement server-side database access;
- add common API error handling;
- add Zod validation helpers;
- add structured logging and request IDs.

Acceptance:
- migrations apply from an empty database;
- health endpoint verifies database connectivity;
- repository tests pass.

Status: implemented; awaiting owner review. Verified: lint, typecheck, format check, unit tests, integration tests on PostgreSQL 18 (migrations applied to an empty database on every run), E2E against a production build with a migrated database, manual 503 check with the database stopped.

### Phase 1 — detailed implementation plan (approved)

Agreed choices: PostgreSQL 18, `uuidv7()` primary keys, Drizzle ORM with the `postgres` (postgres.js) driver, pino for logging.

1. `compose.yaml`: PostgreSQL 18, named volume, port bound to `127.0.0.1` only; init script creates databases `familyhub` (development) and `familyhub_test` (tests).
2. Database roles: `familyhub_owner` (migrations, DDL) and `familyhub_app` (application, DML only via default privileges).
3. Drizzle schema and migrations for `users`, `user_sessions`, `user_settings`, `families`, `family_members`, `family_invitations` per `DATABASE.md`, plus: `uuidv7()` defaults, an `updated_at` trigger, integrity CHECK constraints, and lookup indexes.
4. Server-only database client and repositories with explicit family scoping (membership-checked lookups).
5. Common API error handling (`AppError` → response envelope; unknown errors → 500 without details).
6. Zod helpers for JSON bodies, query strings, and route params.
7. Structured logging (pino) with secret redaction; request IDs generated in `proxy.ts`, returned as `x-request-id`, included in logs.
8. Health endpoint checks database connectivity (503 when unavailable).
9. Scripts: `db:up`, `db:down`, `db:generate`, `db:migrate`, `db:reset`, `test:integration`.
10. Tests: integration tests on `familyhub_test` (migrations from empty DB, repositories, cross-family isolation, active-membership uniqueness, application role cannot run DDL); unit tests for error handling and validation.
11. CI: PostgreSQL via Docker Compose for migrations, integration tests, and E2E.
12. Documentation: `DATABASE.md`, `API.md`, `README.md`, `.env.example`.

## Phase 2 — Telegram Login and family spaces

Tasks:
- implement Telegram OIDC login/callback;
- validate state, nonce, issuer, audience, signature/token, and expiry;
- implement application-managed sessions and logout;
- implement profile;
- create family spaces and invitations;
- accept/revoke invitations;
- implement family membership checks and family switching.

Status: implemented; awaiting owner review. Verified with the development login: lint, typecheck, format check, unit tests (including ID token validation against locally generated keys), integration tests, E2E (desktop and 320 px). Not yet verified: a real Telegram sign-in (requires a bot in @BotFather and an HTTPS URL) and whether Telegram returns `nonce`.

### Phase 2 — detailed implementation plan (approved)

Agreed choices:
- Telegram OIDC (code flow + PKCE S256, scopes `openid profile`). `sub` → `users.telegram_sub`; the `id` claim → `users.telegram_user_id`. The `telegram:bot_access` scope is deferred to Phase 8.
- `nonce` is always sent and strictly verified when present in the ID token. Telegram does not document nonce handling; if the claim is absent, `state` + PKCE protect the flow. Actual behavior is recorded after the first real login.
- A development/test login (`ENABLE_DEV_LOGIN=true`) is used for local development and E2E tests. The application refuses to start with it when `APP_ENV=production`.
- Real Telegram login is verified through a temporary HTTPS tunnel when the bot is ready; otherwise on the staging server later.

Steps:
1. Environment: `APP_ENV`, `AUTH_SECRET`, `TELEGRAM_OIDC_CLIENT_ID`, `TELEGRAM_OIDC_CLIENT_SECRET`, `ENABLE_DEV_LOGIN`.
2. Login flow state (`state`, `nonce`, PKCE verifier, return path) in a 10-minute encrypted HttpOnly cookie.
3. Telegram OIDC login and callback with ID token signature (JWKS), `iss`, `aud`, `exp`, and `nonce` validation.
4. Application sessions: random 32-byte token, SHA-256 hash in the database, HttpOnly/SameSite=Lax cookie (`__Host-` prefix and `Secure` over HTTPS), 30-day lifetime extended on activity, logout revokes the session.
5. CSRF: state-changing API requests require an `Origin` matching the application URL.
6. Families API (create, list, get, update, members), invitations API (create, list pending, revoke, accept), active family selection. Non-members receive 404.
7. Minimal Russian pages: `/login`, `/onboarding`, `/family`, `/invite/[token]`, `/profile`.
8. Tests: unit (token validation, flow cookie, CSRF, return path), integration (services), E2E (two users join one family, expired/revoked invitations, cross-family access, logout).

Acceptance:
- two users can sign in and join one family;
- expired/revoked invitations cannot be accepted;
- cross-family access is denied;
- logout revokes the session.

## Phase 3 — UI shell and design system

Tasks:
- AppShell;
- desktop sidebar and mobile bottom navigation;
- Light/Dark/System themes;
- family switcher;
- loading/empty/error states;
- initial home dashboard;
- Russian localization infrastructure and Russian UI copy.

Acceptance:
- works at 320 px and desktop widths;
- navigation works;
- theme preference persists;
- no horizontal overflow;
- all visible UI is Russian by default.

Status: implemented; awaiting owner review. Verified with lint, typecheck, format check, unit, integration, and E2E tests (desktop and 320 px).

### Phase 3 — implementation notes (approved plan)

Agreed choices:
- Sections that arrive in later phases are already in the navigation. Their pages require sign-in and an active family and state honestly that the section is coming; each later phase replaces its placeholder.
- The theme preference is stored in `user_settings.theme` and mirrored in `localStorage` (`fh-theme`). An inline script in `<head>` applies it before the first paint (no flash). The profile value wins over the browser copy, so the theme follows the user across devices. A small in-house store is used instead of `next-themes`.

Implemented:
1. Route group `src/app/(app)` with `AppShell`: desktop sidebar (brand, family switcher, sections, account), mobile top bar (brand, family switcher, avatar) and bottom navigation (Главная, Покупки, Задачи, Календарь, Ещё). `/more` lists the secondary sections and the profile. Skip link, `aria-current`, 44 px targets, safe-area insets.
2. Themes: Light/Dark/System on `/settings`, `PATCH /api/v1/me/settings`, system changes and other tabs are followed live.
3. Shared components: `PageShell`/`PageHeader`, `PublicPageShell`, `EmptyState`, `ErrorState`, `LoadingState` (skeleton), `UserAvatar`, `FamilySwitcher`; Russian `error.tsx` (inside the shell) and `not-found.tsx`.
4. Home dashboard: greeting with the date in the family time zone, family card with member count and an invite link, summary cards for calendar, tasks, shopping, expiring products, and activity, each linking to its section.
5. Session resolution calls `connection()` so it never runs during prerendering or prefetching (it reads the clock and the database).
6. Tests: unit (theme resolution and the pre-paint script, navigation structure), integration (settings service), E2E (navigation on desktop and mobile, theme persistence across reloads and fresh storage, system theme, every signed-in route checked for Russian text and horizontal overflow, Russian 404 page, CSRF on the settings API).

Known limitations: Telegram profile photos are not shown yet (initials avatar); toasts, bottom sheets, and dialogs arrive with the modules that need them.

## Phase 4 — Shopping

Tasks:
- product catalog and categories;
- shopping lists and items;
- CRUD operations and statuses;
- search and templates;
- realtime synchronization (SSE endpoint, `LISTEN/NOTIFY` fan-out, family-scoped streams);
- purchase flow and idempotency.

Acceptance:
- two family members see updates;
- retried purchase does not create duplicates;
- free-text items work;
- archived lists cannot be edited accidentally.

Status: implemented; awaiting owner review. Verified with lint, typecheck, format check, unit, integration (including concurrent purchases and cross-family isolation), and E2E tests (desktop and 320 px, including live updates between two signed-in members).

### Phase 4 — implementation notes (approved plan)

Agreed choices:
- No starter categories: each family creates its own in the catalog; items without a category are grouped under «Без категории».
- Units are a fixed list of codes (`pcs`, `kg`, `g`, `l`, `ml`, `pack`) shown with Russian names.
- A purchase can be undone («Вернуть»): the item returns to the list and its purchase record is marked cancelled, not deleted.
- Active items are grouped by category; purchased and cancelled items are collapsed at the bottom.

Implemented:
1. Schema and migrations `0002_shopping`, `0003_shopping_updated_at` (see `DATABASE.md` §2): composite same-family foreign keys, `shopping_items.category_id`, `family_id` on template items, item idempotency keys, list versions, purchase cancellation.
2. Services for lists, items, purchases, restore, suggestions, history, catalog, and templates; every write runs in a transaction, locks the list (archived check) and the item where needed, and uses optimistic versions for edits.
3. Idempotency: purchases and template application require `Idempotency-Key`; item creation accepts it. The client keeps the key until the request succeeds, so retries after network errors are safe.
4. Realtime: `pg_notify` inside the writing transaction, one `LISTEN` connection per server process (`src/server/realtime/hub.ts`), SSE endpoint with periodic access re-checks, client hook `useFamilyEvents` that refetches on signals and after reconnecting.
5. UI: `/shopping` (lists and archive), `/shopping/[listId]` (two-step add with suggestions and duplicate warning, one-tap «Куплено», edit sheet, actions sheet: templates, rename, archive, delete), `/shopping/catalog`, `/shopping/templates`, `/shopping/history`; bottom sheet and confirmation dialog components; home dashboard shows the number of items to buy.
6. Tests: unit (quantities, names, `Idempotency-Key`), integration (retries, concurrency, archived lists, version conflicts, cross-family access, database-level same-family references, templates, catalog, suggestions), E2E (add/buy/return, live updates between two members, retried purchase, archived list, catalog and templates, foreign list).

Known limitations: purchase price is stored in the schema but not entered in the UI; adding purchased items to inventory arrives in Phase 5; voice input arrives in its own phase.

## Phase 5 — Household inventory

Tasks:
- inventory lots and movement ledger;
- FIFO consumption;
- adjustments and expiration tracking;
- minimum stock settings;
- suggest adding low-stock products to shopping;
- atomic transactions and concurrency tests.

Acceptance:
- one product supports multiple lots and expiration dates;
- consumption uses FIFO;
- negative stock is impossible;
- repeated idempotency key does not apply a movement twice;
- movement ledger matches balances.

Status: implemented; awaiting owner review. Verified with lint, typecheck, format check, unit, integration (FIFO, insufficient stock, retries, concurrent consumption, ledger invariant, append-only privileges, cross-family isolation), and E2E tests (desktop and 320 px).

### Phase 5 — implementation notes (approved plan)

Agreed choices:
- А. An `inventory_operations` table owns the idempotency key; movements reference the operation.
- Б. One unit per product (`products.stock_unit`), fixed by the first stock-in; no unit conversion.
- В. Inventory is tracked for catalog products only; a free-text purchase creates its product when added to inventory.
- Г. Expiration is a calendar date; "expiring soon" means within 7 days in the family's time zone.
- Д. At the minimum, the app offers adding the product to a shopping list; nothing is added automatically.
- Е. Expired stock is highlighted, never written off automatically.

Implemented:
1. Schema and migrations `0004_inventory`, `0005_inventory_ledger` (see `DATABASE.md` §3), including append-only privileges for the ledger.
2. `inventory.service.ts`: stock-in (from a product, a new name, or a purchased item), FIFO or single-lot consumption, recount, write-off, lot date/note edits, minimums, overview, product detail, expiring lots. Quantities use exact decimal arithmetic (`src/lib/inventory.ts`, BigInt thousandths).
3. Shopping integration: «В запасы» on purchased items (once per purchase), `inInventory` flag, undo blocked after stock-in.
4. UI: `/inventory` (search, «Мало», expiry badges, «В покупки»), `/inventory/[productId]` (lots, use, add lot, recount, edit date, write-off, minimum, movement history), `/inventory/expiring`; the dashboard card shows lots expiring within 7 days.
5. Realtime signals for inventory changes.

Known limitations: units are not converted (g ↔ kg); movement history shows the last 50 entries; lots emptied by consumption are hidden (their movements stay in the history).

## Phase 6 — Tasks

Tasks:
- private and family tasks;
- assignees, statuses, priorities, due dates;
- comments and checklists;
- recurrence;
- notification outbox events.

Acceptance:
- assign another family member;
- update status and add comments;
- cross-family task access is denied;
- recurrence does not create duplicate instances.

Status: implemented; awaiting owner review. Verified with lint, typecheck, format check, unit (recurrence rules, due states, time zones), integration (assignment, statuses, comments, conflicts, cross-family and private-task isolation, recurrence without duplicates including concurrent closing, outbox events), and E2E tests (desktop and 320 px).

### Phase 6 — implementation notes (approved plan)

Agreed choices:
- А. A private task belongs to a family but is visible only to its creator and cannot be assigned to others.
- Б. Recurrence: daily, weekly on chosen days, monthly, yearly, with an interval; requires a due date. The next instance is created when the current one is completed or cancelled, in the same transaction; duplicates are impossible.
- В. Due date with an optional time in the family time zone; without a time the task is overdue after the day ends.
- Г. `notification_outbox` now: "assigned to you" and "due soon" (one hour before, or 09:00 for all-day tasks). Delivery comes with Phase 8.
- Д. Any member edits and deletes family tasks; comments are edited or deleted by their author only; a fully ticked checklist does not close the task.
- Е. All task tables carry `family_id` with composite foreign keys; realtime events about private tasks go to their creator only.

Implemented:
1. Migrations `0006_tasks`, `0007_tasks_updated_at` (see `DATABASE.md` §4 and `notification_outbox`).
2. `src/lib/tasks.ts` (recurrence rules, due states, time-zone conversion, reminder times) and `tasks.service.ts` (tasks, assignees, checklist, comments, recurrence, outbox, dashboard counts).
3. API (`API.md` §6) and realtime entity `task`.
4. UI: `/tasks` (Все/Мои/Личные, status, priority, assignee and text filters, groups Просрочено/Сегодня/Ближайшие 7 дней/Позже/Без срока, quick «Начать»/«Выполнить»), `/tasks/[taskId]` (status actions, edit form, assignees, checklist, comments, recurrence, delete); the dashboard card shows overdue and today's tasks.

Known limitations: notifications are queued but not delivered until Phase 8; editing one occurrence separately from the series is not supported (editing an instance changes only that instance, the rule applies to future ones); a series is created only from the task form, not from the calendar.

## Phase 7 — Calendar and reminders

Tasks:
- events and participants;
- month/week/agenda views;
- RRULE recurrence;
- timezone handling;
- reminders and the worker process (scheduled jobs);
- in-app notification delivery.

Acceptance:
- events display correctly in the configured timezone;
- all-day events do not shift dates;
- reminders are processed once;
- recurring-series edits use an explicit scope.

Status: implemented; awaiting owner review. Verified with lint, typecheck, format check, unit (series expansion, DST, all-day dates, reminder times, escalating task reminders), integration (time zones, birthdays, the three edit scopes, conflicts, access, reminders delivered once with two concurrent workers, recurring reminders, task reminders until completion, standalone reminders), and E2E tests (desktop and 320 px, including a real worker pass).

### Phase 7 — implementation notes (approved plan)

Agreed choices:
- А. Events keep their rule (`rrule`); occurrences are expanded on read; per-occurrence changes are exceptions; edits name a scope (only this / this and following / all).
- Б. Timed events are stored in UTC with a time zone and keep their wall-clock time; all-day events are dates.
- В. Birthdays are a separate kind: yearly, all-day, optional age.
- Г. Several reminders per event (participants, or the author); reminders before every occurrence; standalone personal reminders on `/reminders`.
- Д. A worker process for reminders and the outbox, safe to run in several instances.
- Е. In-app notifications: a bell with the unread count and `/notifications`.
- Ж. Participants and private events follow the task rules.
- Owner addition: task due-date reminders become more frequent towards the deadline, with a «Напоминать о сроке» switch per task.

Implemented:
1. Migrations `0008_calendar`, `0009_calendar_updated_at` (see `DATABASE.md` §5, `notification_outbox`, `notifications`).
2. `src/lib/calendar.ts` (expansion, timing, reminder times, view ranges), `events.service.ts`, `reminders.service.ts`, `notifications.service.ts`, `src/server/jobs/notifications.job.ts`, `src/worker/index.ts`.
3. API (`API.md` §7). The calendar list lives at `/families/:familyId/calendar-events` because `/families/:familyId/events` is the realtime stream.
4. UI: `/calendar` (month, week, list; day list under the month grid on phones), event form (all-day, end date, recurrence, participants, reminders, visibility, birthdays), `/calendar/events/[eventId]` with scope dialogs, `/reminders`, the bell and `/notifications`, the dashboard card with today's events, «Напоминать о сроке» in the task form.
5. One shared realtime connection per family in the browser (pages and the bell subscribe to it).

Known limitations: only in-app delivery (Telegram and Web Push come in Phase 8); the worker must be started separately (`npm run worker`) and has no Docker service yet; editing «all occurrences» after changing the schedule drops per-occurrence changes; the week view is a list of days, not an hourly grid.

## Phase 8 — Telegram Bot and Web Push

Tasks:
- Telegram webhook;
- `/start`, `/shopping`, `/tasks`, `/today`, `/add`, `/reminders`, `/help`;
- inline callbacks;
- secure account linking;
- outbox worker;
- Web Push subscription and delivery;
- per-user channel preferences.

Acceptance:
- webhook secret is verified;
- duplicate updates do not repeat actions;
- bot does not message users who have not started it;
- invalid push subscriptions are deactivated;
- delivery failures are observable.

Status: implemented; awaiting owner review. Verified with lint, typecheck, format check, unit, integration (linking with one-time tokens, wrong-account and reused links, redelivered updates, webhook secret, commands and buttons with idempotent presses, cross-family refusal, Telegram delivery once, retries after 5xx, blocked chats, disabled channels, Web Push delivery and 410 deactivation), and E2E tests (desktop and 320 px). The production image was built and the stack (db, migrate, web, worker) started locally; real Telegram and Web Push were not exercised (no bot token configured locally).

### Phase 8 — implementation notes (approved plan)

Agreed choices:
- А. Webhook with a secret header on the server, long polling in the worker locally; one update handler deduplicated by `update_id`.
- Б. Linking through a one-time 10-minute `t.me` link; only the Telegram account used for sign-in can be linked; no messages to users who have not started the bot or blocked it.
- В. Commands `/shopping`, `/tasks`, `/today`, `/add`, `/reminders`, `/family`, `/help` with inline buttons.
- Г. Channel switches per user; deliveries recorded per target; temporary failures retried, permanent ones recorded.
- Д. Web Push with VAPID keys (`npm run vapid:generate`) and a push-only service worker (`public/sw.js`).
- Е. Deployment files prepared (`Dockerfile`, `compose.prod.yaml`, Caddy, `docs/DEPLOYMENT.md`); deploying to the VPS is a separate step with the owner.

Known limitations: one bot cannot serve the server (webhook) and a local machine (polling) at the same time; push on iPhone works only for the installed PWA (manifest arrives in Phase 11); the delivery log is visible to users only as the latest failure per channel.

## Phase 9 — Finance, notes, and activity history

Tasks:
- manual expenses;
- categories and budgets;
- finance summaries;
- private/family notes;
- tags and search;
- activity history.

Acceptance:
- expenses are created manually only;
- totals are correct by period/category;
- private notes are invisible to other family members;
- ordinary users cannot modify activity history.

Status: implemented; awaiting owner review. Verified with lint, typecheck, format check, unit (exact money arithmetic, month ranges), integration (manual-only expenses, idempotent creation, totals by month/category/payer/budget, versions, cross-family checks, private notes hidden in lists, search and direct access, activity content and privileges), and E2E tests (desktop and 320 px).

### Phase 9 — implementation notes (approved plan)

Agreed choices:
- А. Expenses in the family currency; no conversion; other currencies are reported separately.
- Б. Monthly budgets: one overall and one per category, valid every month.
- В. Family expense categories with optional suggested defaults; expenses are manual only; any member edits or deletes them.
- Г. Month summary with category donut, budget progress, payers and a 6-month trend (Recharts).
- Д. Private and family notes with tags (instead of a category), pinning and search.
- Е. Append-only activity history written with every important shared action; private records and note contents are never logged.

Implemented:
1. Migrations `0012_finance_notes_activity`, `0013_activity_append_only`.
2. `finance.service.ts`, `notes.service.ts`, `activity.service.ts`; activity logging added to families (joining), shopping, inventory, tasks, calendar, finance and notes.
3. UI: `/finance` (summary, charts, budgets, categories, expenses), `/notes`, `/notes/[noteId]`, `/activity` (filters, paging); the dashboard history card shows the latest action. The "coming soon" placeholder is removed: every section is implemented.

Known limitations: no currency conversion; budgets are monthly only; note search uses `ILIKE` (no Russian morphology); history entries keep the title at the time of the action.

## Phase 10 — Voice input

Tasks:
- select a speech-to-text provider;
- validate and securely upload audio to the server's voice storage volume;
- transcribe and parse shopping items;
- preview/edit/confirm flow;
- delete temporary audio according to retention policy.

Acceptance:
- no shopping items are saved before confirmation;
- recognition errors do not discard transcript text;
- audio size and MIME type are validated;
- expired audio is deleted.

Status: postponed by the owner (2026-12-01) until a speech-to-text provider is chosen. Options reviewed: Yandex SpeechKit (synchronous recognition, 30 s / 1 MB, OggOpus or LPCM), self-hosted GigaAM v3, OpenAI transcription, Groq Whisper; SaluteSpeech is closed to new clients. An LLM step for parsing speech and scanning receipts into purchases and expenses was discussed as a later phase; it needs an owner decision because expenses are manual-only (CLAUDE.md §3).

## Phase 11 — Stabilization and launch

Tasks:
- end-to-end scenarios;
- security tests;
- membership and access-control audit (API, SSE streams, stored files, database roles);
- performance checks;
- backup and restore verification;
- production environment: Netherlands VPS, Docker Compose (`web`, `worker`, `db`, `proxy`), TLS, firewall, SSH key-only access;
- verify accessibility from Russian networks;
- monitoring;
- PWA manifest and service worker;
- browser/device checks.

Acceptance:
- all MVP acceptance criteria in PRD pass;
- no unresolved critical/high security issues;
- migrations are reproducible;
- backup restoration has been tested;
- deployment and rollback instructions exist.

Status: part A (everything that does not need the server) is implemented; part B is in progress: the server is prepared and the application is deployed (2026-12-05); real Telegram sign-in, bot and Web Push, backup restore on the server and the external uptime monitor remain.

### Phase 11 — implementation notes (approved plan)

Part A — implemented:
1. PWA: web app manifest, icons (including maskable and Apple touch), service worker registered on every page with a cached self-contained offline page; nothing else is cached.
2. Security: Content Security Policy and other security headers; rate limits for sign-in, invitation acceptance and Telegram link tokens; access-control audit over every API route (anonymous and cross-family, SSE included, victim data verified unchanged); database role checks (no superuser, no DDL, no trigger changes, no migration history changes); `npm audit` — no production vulnerabilities (4 moderate in `drizzle-kit`'s bundled esbuild dev server, which is never started).
3. Performance: `scripts/perf-check.mjs`; local production build p95 under 100 ms for pages and under 30 ms for API endpoints, so the delay seen on the VPS comes from the network or the server, not the application.
4. Backups: `backup` service (daily, 14 days), `restore.sh`, rollback via the previous image; restoration verified with `scripts/backup-restore-check.sh` (42 tables identical, privileges preserved).
5. Monitoring: heartbeats (migration `0014_service_heartbeats`), `/api/v1/health` service states and `?strict=1`, log rotation, restart policies.
6. Documentation: `docs/DEPLOYMENT.md` (server preparation, deployment, update, rollback, backups, restore, monitoring).

MVP acceptance criteria (PRD §8) and their automated tests:
1. Sign-in and joining a family — `family.spec.ts` "two users sign in and join the same family" (development login; real Telegram sign-in is checked manually on the server).
2. Shopping sync — `shopping.spec.ts` "two family members see each other's changes live".
3. Multiple lots — `inventory.spec.ts`, `inventory-services.test.ts`.
4. FIFO balances and ledger — `inventory.spec.ts` "lots are consumed FIFO and negative stock is refused", `inventory-services.test.ts`.
5. Over-consumption and duplicates — `inventory.spec.ts` "a retried consumption is applied once", `shopping.spec.ts` "a retried purchase does not create a duplicate".
6. Task assignment, statuses, comments — `tasks.spec.ts`.
7. Events and reminders processed — `calendar.spec.ts`, `calendar-services.test.ts`.
8. Notification channels — `calendar.spec.ts` (in-app), `telegram-and-push.test.ts` (Telegram and Web Push with fake providers; real delivery is checked on the server).
9. Manual expenses in summaries — `finance-notes.spec.ts`, `finance-notes-activity.test.ts`.
10. Private notes — `finance-notes.spec.ts`.
11. Cross-family access — `access-audit.spec.ts`, `family.spec.ts`, per-section E2E tests.
12. Mobile screens — every E2E test also runs in the 320 px project.

Part B — done on 2026-12-05: a dedicated server (89.124.78.143, 1 vCPU, 1 GB RAM, 10 GB disk, Ubuntu 24.04) with a 2 GB swap file, ufw (SSH, 80, 443), unattended security upgrades, the `deploy` user (key only; root and password login disabled), `.env.production` with secrets generated on the server, the image `sha-de01792` pulled from GHCR and the stack running at `https://sitdikhub.duckdns.org` (health `strict` 200, first backup written, about 250 MB of memory in use). SSH from Russian networks to the server times out, so administration goes through the owner's Moscow relay (`ProxyJump`); the site itself opens from a Russian network. Real Telegram sign-in works since `sha-a5f8dea` (2026-12-05): the first attempt failed because a profile claim of the real ID token did not fit the schema written from the documentation sample; profile claims are now read leniently. The bot webhook and commands are registered. Backup restore verified on the server (2026-12-06): a fresh dump restored into a scratch database with `restore.sh`; all 43 tables have the same row counts, the application role reads data, cannot delete activity logs or create tables, 16 migrations recorded; the scratch database was dropped. Remaining: the bot and Web Push checked on a real phone, external uptime monitor (the owner's account).

Original scope of part B: server preparation (firewall, SSH keys only, deployment user, automatic updates), deployment to `sitdikhub.duckdns.org`, real Telegram sign-in, bot and Web Push, accessibility from Russian networks, backup restore on the server, external uptime monitor. Phase 11 is complete only after part B.

## Phase 12 — Everyday usability

Goal (owner, 2026-12-02): opening the app shows what matters most right now, and adding a task or a shopping item takes the least effort. Fewer empty areas: every screen leads with content, not controls.

Owner decisions:
- Tasks, calendar events, birthdays, and reminders are shown together in one section, «План». The data model stays as it is; only the presentation is merged.
- The shopping list is a flat list in the order items were added, not grouped by category. Category stays an optional item field (item editor, catalog, inventory).

Parts (each is reported and approved separately):
- 12A — structure and density: navigation «Сегодня · Покупки · ＋ · План · Ещё», the «План» section (agenda by day plus month grid with the selected day's list), compact rows, filters in a sheet, the shopping section opens straight on a list with the add field at the bottom, a basic quick-add sheet behind «＋».
- 12B — «Сегодня» and fast input: priority home (important, upcoming 14 days, to buy), phrase parsing in quick add («молоко 2 л, хлеб», «оплатить свет 25 числа каждый месяц») with a review step, PWA shortcuts, three-column desktop home.
- 12C — Telegram that gets things done: «Сделано» and «Отложить» buttons in notifications, tasks that remind until done, one message with newly added shopping items, birthdays a week ahead, a morning summary, quiet hours.

Status: 12A, 12B and 12C implemented; 12C awaits owner review. Real Telegram delivery is verified after deployment (Phase 11B).

### Phase 12A — implementation notes (approved plan)
1. Navigation «Главная · Покупки · ＋ · План · Ещё»; the sidebar has a «Добавить» button; «Ещё» is a grid of tiles. `/tasks`, `/calendar`, `/reminders` redirect to «План»; task and event pages link back to it; reminder notifications open «План».
2. Quick-add sheet (`src/app/(app)/_quick-add`): shopping item (remembered list, a default «Покупки» list on one tap when there are none), task (optional date and time, «Срочно», assigned to the author like the full form), event (all-day when no time), reminder. «Все поля» opens the full task or event form prefilled.
3. «План» (`/plan`): feed and month views over the existing task, event, and reminder APIs; quick chips, filters sheet, completion from the row, reminder edit and delete sheet.
4. Shopping: `/shopping` opens the remembered list (cookie `fh_shopping_list`, a list ID only); flat list in the order added; switcher chips; add field fixed at the bottom with one-line parsing (`parseShoppingEntry`); all lists at `/shopping/lists`; templates, catalog, history in the «⋯» menu.
5. Compact page frame: smaller headings and spacing on phones.
6. No database or API changes.

Known limitations (12A): a quantity typed before the name keeps the grammatical case («2 л молока» → «молока»); the week view of the old calendar was removed (feed and month remain); the home page was replaced in 12B.

### Phase 12B — implementation notes
1. «Сегодня» replaces the dashboard (docs/DESIGN.md §6): summary row, «Важно», «Скоро», «Купить», invitation hint; one, two or three columns by screen width; realtime signals refresh the server-rendered page.
2. Phrase parsing (`src/lib/quick-parse.ts`): date, time, repetition and urgency in Russian, with the recognized result shown before saving; tasks get the repetition and priority, events the repetition.
3. Several shopping items in one line (`parseShoppingEntries`; a comma between digits stays a decimal separator), with a preview and «Уже в списке» for duplicates; the rest of the line is kept after a failure.
4. PWA manifest shortcuts open the quick-add sheet (`?add=item`, `?add=task`).
5. No database or API changes.

Known limitations (12B): the parser understands the common phrases listed in docs/DESIGN.md, not free speech; a quantity typed before a name keeps its case («2 л молока»); the «Купить» block shows the list «Покупки» opens on, not every list.

### Phase 12C — implementation notes
Owner decisions (2026-12-03): reminders until done are on by default for tasks with a due date; on the due day they come in the morning, at lunch, then more and more often; if the task is still open they continue on the following days. Quiet hours 23:00–08:00 and the summary at 08:00 by default; new shopping items go to all other members, collected for 5 minutes.
1. One task switch «Напоминать, пока не отмечу» (`tasks.remind`); the due-day schedule and the daily `TASK_OVERDUE` reminders are in docs/DATABASE.md §4.
2. Telegram buttons «✓ Сделано», «Через час», «Завтра» on task reminders and «✓ Готово», «Через час», «Завтра» on personal reminders (`task_reminder_snoozes`, `snoozeReminder`); «✓ Сделано» on an assignment.
3. «Новое в списке «…»»: one message per list and recipient with the items others added (grouped by author), the number to buy and «Показать список с ✓».
4. Birthdays: a new birthday is preset to remind a week before and on the day; reminders go to the whole family when no participants are chosen; existing birthdays got both reminders in migration `0015`.
5. Morning summary at the member's time: overdue and today's tasks (with «✓» buttons), today's events and reminders, birthdays within 7 days, how much to buy; nothing important → no message.
6. Quiet hours and settings: Settings → «Когда присылать» (summary on/off and time, quiet hours on/off and range, new shopping items on/off).
7. Migration `0015_notifications_until_done`.

Known limitations (12C): real Telegram and Web Push delivery is tested with a fake transport only until the server is deployed; quiet hours and the summary use the family's time zone; personal reminders have no «until done» repetition (only «Отложить»); the summary covers the member's own and unassigned tasks they created («Мои»).

### Bot buttons (owner request, 2026-12-06)
The bot is driven by buttons instead of commands (docs/DESIGN.md §7, «Telegram bot without commands»): a persistent keyboard with the four sections, screens redrawn in place (`src/server/telegram/screens.ts`), plain text as shopping entries with «✕», «В другой список» and «Это задача» (`src/server/telegram/text-add.ts`). The command menu shows `/menu` and `/help`; the old commands still work. No database changes; `getShoppingItem` was added to the shopping service for moving items. Tests: `tests/integration/telegram-bot-buttons.test.ts` (keyboard, screens, plain text, undo, move, task, other families' records). Known limitations: moving items is add-then-remove (each step idempotent per press, redelivery completes it); the keyboard appears for already linked users after `/start` or `/menu`.

## Phase 13 — Вишлист (owner idea 11, approved 2026-12-06)

Design: `docs/superpowers/specs/2026-12-06-wishlists-design.md`; plan: `docs/superpowers/plans/2026-12-06-wishlists.md`. Owner decisions: every member has their own wishlist visible to the whole family; wishes have a photo, a link and a price; lists for children without an account; photos are stored in PostgreSQL; the section is named «Вишлист».

Implemented: migrations `0016_wishlists`, `0017_wishlists_updated_at`; `wishlists.service.ts` (lists, wishes, «Я подарю» hidden from the owner), `wishlist-images.service.ts` (`sharp`, WebP full + thumb), API routes (docs/API.md §9.1), screens under `/wishlists` (docs/DESIGN.md §7). Tests: `tests/unit/wishlist.test.ts`, `tests/unit/binary-body.test.ts`, `tests/integration/wishlists.test.ts`, `tests/integration/wishlist-images.test.ts`, `tests/e2e/wishlist.spec.ts`.

Known limitations: no sharing outside the family; no fetching of photo or price from a shop link; one list per person; no notifications about wishes; a child's list cannot yet be attached to the child's account later; every daily backup copies all photos.

## Phase 14 — Barcode scanner for inventory (owner idea 9, approved 2026-12-06)

Design: `docs/superpowers/specs/2026-12-06-barcode-scanner-design.md`; plan: `docs/superpowers/plans/2026-12-06-barcode-scanner.md`. Owner decisions: names come from the family's own barcodes, then Open Food Facts; recognition with the `barcode-detector` WebAssembly ponyfill (CSP `'wasm-unsafe-eval'`, camera allowed for this site); a price typed at stock-in becomes one expense.

Implemented: migrations `0018_product_barcodes`, `0019_product_barcodes_updated_at`; `barcodes.service.ts`, `integrations/open-food-facts.ts`, stock-in `barcode`/`price`/`expenseCategoryId` with `createExpenseInTransaction`; `GET /families/:id/barcodes/:code`; `BarcodeScannerSheet`, scan buttons in «Добавить в запасы» and the inventory search. Tests: `tests/unit/barcode.test.ts`, `tests/integration/barcodes.test.ts`, inventory E2E (manual digits, price → expense, remembered code, search by scan, security headers), access audit fixture; a fake-camera check recognised an EAN-13 from video under the production CSP.

Known limitations: no scanning in the shopping list, no QR codes or receipts; Open Food Facts knows fewer Russian products and almost no household goods; no torch control; the price is not remembered for the next purchase.

## Phase 15 — Prices in shopping (owner request, approved 2026-12-06)

Design: `docs/superpowers/specs/2026-12-06-shopping-prices-design.md`. Owner decisions: Open Food Facts off (barcodes only from the family memory); prices both per item and as one receipt total; purchases go to «Продукты»; the rule on expenses (CLAUDE.md §3, PRD FR-FIN-05) now reads «only from amounts the user confirmed». Receipt QR scanning is not wanted.

Implemented: migration `0020_purchase_expense`; `price-memory.ts` (last unit price per name, estimates), `purchases.service.ts` (price, unrecorded purchases, «Записать покупку»), `ensureGroceriesCategory` (also the stock-in default), list items with `estimate`/`price`/`recorded`, suggestions with `lastPrice`; UI: estimate line, «≈» per item, «В корзине» with price fields, «Записать покупку» sheet. Tests: `tests/integration/shopping-prices.test.ts`, shopping E2E.

Known limitations: the price memory matches by name (case, spaces, «ё» ignored), not by product or shop; the suggestion price is shown in rubles; changing a recorded purchase means editing the expense in «Финансы».

## Phase gate

After each phase, Claude Code must report in Russian:
1. what was implemented;
2. files changed;
3. migrations added;
4. commands and test results;
5. known limitations;
6. manual verification steps.

Claude Code must wait for the user's next instruction before starting another phase.
