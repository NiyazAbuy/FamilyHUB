# Claude Code Instructions — Family Hub

## 1. Mandatory language rules

These rules are mandatory and have higher priority than stylistic preferences:

1. All technical documentation and repository instructions are written in English.
2. The Family Hub product UI MUST be Russian by default. This includes navigation, buttons, labels, forms, placeholders, validation messages, notifications, empty states, onboarding, and all user-facing system messages.
3. Build the localization structure so another language, especially English, can be added later. Do not hardcode user-facing Russian strings throughout business logic; use a centralized localization approach.
4. ALWAYS communicate with the project owner in Russian. This includes plans, clarifying questions, explanations, progress updates, error reports, test summaries, and final reports.
5. Code identifiers, database identifiers, API paths, and developer-facing comments must be in English.
6. Do not switch the conversation language to English just because repository documentation is English.

## 2. Before starting any task

- Read this file and the relevant documents in `docs/`.
- Inspect the existing repository, package files, configuration, migrations, and current implementation.
- Do not overwrite or remove working code without a clear reason.
- If the repository already contains code, report its current state and propose the smallest safe change.
- Work only on the current phase in `docs/DEVELOPMENT_PLAN.md`, unless the user explicitly requests otherwise.
- Explain your plan in Russian before making substantial changes.

## 3. Product decisions that must not be changed silently

- The product is a PWA, NOT a Telegram Mini App.
- Use the official current Telegram Login/OIDC flow for web authentication. Do not use Telegram Mini App `initData` as the PWA login mechanism.
- Telegram Bot API is a separate integration. A bot can send a user private messages only after the user has initiated the bot using `/start` and Telegram permits the conversation.
- PostgreSQL is the primary database.
- The application is self-hosted on a VPS in the Netherlands with Docker Compose. Vercel and Supabase are not used (see `docs/ARCHITECTURE.md`, section 2.1).
- Family-owned records must be isolated by `family_id`.
- Family members have equal permissions for ordinary shared records. Do not introduce a hidden super-admin role.
- Finance records come only from amounts the user entered or confirmed: a price typed at stock-in, or «Записать покупку» in a shopping list (owner decision 2026-12-06). Marking an item «Куплено» alone never creates an expense.
- Inventory is tracked as separate lots because lots may have different expiration dates.
- FIFO is the default inventory consumption strategy.
- Voice input in the first release is limited to shopping items and always requires a user review/confirmation step.
- Offline editing and offline synchronization are not part of the MVP.
- Support Light, Dark, and System themes.

If a decision must change due to a technical constraint, explain the reason, impact, and alternatives in Russian and wait for approval.

## 4. Preferred technology stack

- Next.js App Router
- React and TypeScript (`strict: true`)
- Tailwind CSS and shadcn/ui
- PostgreSQL (self-hosted in Docker)
- Drizzle ORM and Drizzle migrations
- Zod for input validation
- React Hook Form for complex forms
- Recharts for charts
- Vitest and Playwright
- Docker Compose on a Netherlands VPS (web, worker, PostgreSQL, TLS reverse proxy)
- Server-Sent Events with PostgreSQL `LISTEN/NOTIFY` for realtime updates
- Server filesystem (Docker volume) for temporary voice files
- Telegram Bot API and Web Push
- A dedicated worker process for background jobs

Check current library compatibility before installing dependencies. Do not rely on outdated APIs.

## 5. Architecture and implementation rules

- Separate UI, application services, repositories/data access, and integrations.
- Keep business logic and database access on the server.
- Every family-scoped request must verify the authenticated user's membership in the requested family.
- Never trust `user_id`, `family_id`, Telegram IDs, or permissions sent by the client without server-side verification.
- Validate all external input with Zod.
- Use transactions for operations that modify multiple related records.
- Use idempotency keys for purchases and inventory movements.
- Prevent negative inventory balances.
- Use `NUMERIC` for quantities and money, never floating-point types for stored values.
- Store timestamps in UTC and display them using the user's/family's configured timezone.
- Use optimistic concurrency or row locking for concurrent updates.
- Avoid `any` unless there is a documented technical reason.
- Do not duplicate business rules across modules.

## 6. Authentication and security

- Keep secrets only in server-side environment variables.
- Validate Telegram OIDC on the server, including state, nonce, issuer, audience, signature/token validation, and expiration.
- Use application-managed sessions. Generate cryptographically random session tokens and store only their hashes.
- Session cookies must be HttpOnly, Secure in production, and SameSite=Lax or stricter.
- Implement logout and session revocation.
- Protect state-changing requests against CSRF.
- The browser never accesses the database directly. PostgreSQL is reachable only from the server's private network; use a least-privilege application role separate from the migration role.
- Protect realtime streams (SSE) and stored files with the same session and family membership checks as the API.
- Never expose Telegram bot tokens, database credentials, or provider secrets to the browser.
- Never commit the `.claude/` folder or `.env` files (the `.env*.example` templates are the only exception).
- Do not log tokens, cookies, secrets, private note contents, or raw voice recordings.
- Prevent cross-family access even when a user guesses or substitutes a UUID.
- Verify Telegram webhook secret headers and deduplicate update IDs.

## 7. Database rules

- All schema changes must use migrations.
- Do not modify production schema manually.
- Add appropriate foreign keys, checks, unique constraints, and indexes.
- Use soft deletion for important records where specified.
- Inventory balance changes must go through atomic server-side movement operations. Do not expose a generic client-side balance update.
- Enforce idempotency keys with database unique constraints.
- Ensure related records belong to the same family.
- Keep activity history append-only for ordinary users.

## 8. Notifications

- Create notification outbox records in the same transaction as the business event when delivery is required.
- Send notifications through a background worker, never directly inside the user's request.
- Implement retries, exponential backoff, idempotency, delivery status, and provider error handling.
- Respect user channel preferences.
- Do not attempt Telegram private messages until the user has started the bot.
- Deactivate invalid Web Push subscriptions.

## 9. Quality standards

- Implement loading, empty, error, success, and disabled states.
- Do not lose user input after network or validation errors.
- Do not add fake production data.
- Do not leave empty catch blocks or pretend-working placeholders.
- Add tests for successful paths and important failure/security cases.
- After each phase run lint, typecheck, unit/integration tests, and relevant E2E tests.
- Fix failures before declaring a phase complete.
- Update the relevant documentation whenever architecture, database, API, or UX changes.

## 10. Design work and design plugins

Design sources — read the relevant ones before any UI change:

- `DESIGN.md` (repository root) — visual language: tokens, typography, components, depth, do's and don'ts, invariants, known gaps. Design plugins read it from the root (design-superpowers detects the project as maturity L1 because of it).
- `docs/DESIGN.md` — UX specification: navigation, screens, flows, required states, copy rules. It wins on behavior.
- `src/app/globals.css` — token values. It wins on values.
- `.superdesign/init/` — Superdesign repository context: component and layout sources, routes, theme, page dependency trees.

Which plugin to use:

| Task | Plugin / skill |
|---|---|
| Build or restyle a screen or component in code | `frontend-design`, constrained by `DESIGN.md`; `design-superpowers:design` to compose from existing components |
| Review UI: UX heuristics, WCAG AA, conformance to `DESIGN.md` | `design-superpowers:design-review`; `ui-ux-pro-max` checklists (accessibility, touch, forms) |
| Explore visual variants on a canvas before coding | `superdesign` (requires `npx --yes @superdesign/cli@latest login`; sends UI code context to superdesign.dev — confirm with the owner first) |
| Change tokens or add a reusable component | `design-superpowers:ds-make`, then update `globals.css` and `DESIGN.md` together |
| Refresh `DESIGN.md` after visual changes | `design-superpowers:map-design` (enrich mode) |
| Check new UI for generic "template" look | `taste-skill` rules, subordinate to `DESIGN.md` |

Not used for this product: `mobile-app-design` (native iOS code; Family Hub is a PWA), `spritecook` (game art), and the landing-page / portfolio styles of `taste-skill` and `ui-ux-pro-max`, unless the owner asks for marketing pages.

Scope and checks for design tasks:

- A design task changes screens, components, and styles only. Do not change server logic (`src/server/**`, API route handlers, database schema and migrations, the worker). If a design needs a server change, stop and ask the owner.
- Base every design on `docs/DESIGN.md`: warm Light and Dark themes, a 5-item bottom bar on phones, a sidebar on desktop. When the design changes, update `docs/DESIGN.md` (behavior, navigation, screens) and `DESIGN.md` (visual language) in the same change.
- User-facing text only through `messages/ru.json`. Never write Russian (or any user-facing) strings directly in components.
- Keep all three themes (Light, Dark, System) working, and every screen usable at 320 px width.
- After changes run `npm run lint`, `npm run typecheck`, and the E2E tests (`npx playwright test`). E2E tests find elements by labels from `messages/ru.json`: when a label changes, update the tests in the same change.

Rules that override plugin advice:

- Plugins never override section 3 of this file, `docs/DESIGN.md`, or the invariants in `DESIGN.md`. A suggestion of a new palette, hue, font, visual style (gradients, glassmorphism, bento, etc.), or UI library is a proposal: explain it in Russian and wait for approval.
- Do not create a second source of truth (`.ds-context.md`, `design-system/**/MASTER.md` from `ui-ux-pro-max --persist`, Figma-linked token files) without approval.
- Canvas drafts and generated mock-ups are references, not code to paste: implement with the project's components, tokens, and Russian copy from `messages/ru.json`. Never ship English or placeholder text.
- A visual change updates `DESIGN.md` (and `globals.css` for tokens) in the same change; a behavior change updates `docs/DESIGN.md`. Re-run Superdesign init (or refresh the affected `.superdesign/init/` files) when shared components, layouts, or tokens change.
- Never pass `.env*`, secrets, real family data, or server code beyond what a UI draft needs as context to an external design service.
- After a visual change, also check keyboard focus and both themes at 320 px and desktop widths by eye, not only through tests.

## 11. Required report after each task

Always write the report in Russian and include:
1. What was implemented.
2. Files created or changed.
3. Database migrations added.
4. Commands/tests executed and their results.
5. Known limitations or remaining work.
6. How the user can manually verify the result.

Do not claim a phase is complete until its acceptance criteria in `docs/DEVELOPMENT_PLAN.md` are met. Do not start the next phase automatically.
