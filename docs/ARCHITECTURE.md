# Technical Architecture — Family Hub

## 1. Architectural approach

Build a modular monolith using Next.js App Router. Do not start with microservices. The web application, API, Telegram webhook, and background workers may have separate entry points but should reuse the same application/service layer and database.

## 2. Preferred stack

| Layer | Technology |
|---|---|
| Web/PWA | Next.js App Router, React, TypeScript strict |
| UI | Tailwind CSS, shadcn/ui |
| Forms | React Hook Form, Zod |
| Backend | Next.js Route Handlers |
| Database | PostgreSQL (self-hosted, Docker) |
| ORM | Drizzle ORM |
| Realtime | Server-Sent Events backed by PostgreSQL `LISTEN/NOTIFY` |
| Storage | Server filesystem (Docker volume) for temporary voice files |
| Charts | Recharts |
| Tests | Vitest, Playwright |
| Hosting | Self-hosted VPS in the Netherlands, Docker Compose, reverse proxy with TLS |
| Notifications | Telegram Bot API, Web Push, in-app |
| Scheduler | Dedicated worker process (same codebase) |

Verify current package compatibility before implementation.

### 2.1 Hosting decision (approved by the project owner)

The application is self-hosted on a VPS in the Netherlands. Vercel and Supabase are not used.

Reasons:
- Vercel custom domains have been reported as inaccessible from Russia without a VPN; the primary users are in Russia.
- Paid tiers of Vercel and Supabase are billed through Stripe, which does not accept Russian cards.
- A server in Russia may have restricted access to Telegram endpoints (`oauth.telegram.org`, `api.telegram.org`), which authentication and notifications depend on. A Netherlands server avoids this.
- Application-managed sessions (Telegram OIDC) do not integrate with Supabase Auth, so Supabase RLS/Realtime authorization would require extra token bridging.

Consequences:
- The browser never connects to the database or a third-party realtime/storage service directly; all data access goes through the Next.js server, which enforces session and family membership checks.
- Accessibility of the chosen server IP from Russian networks must be verified after provisioning (some hosting IP ranges are throttled).
- Backups, TLS, monitoring, and OS updates are the project's responsibility (see section 12).

Fallback: if self-hosting proves impractical, the previous option (Vercel + hosted Supabase) can be reconsidered with the owner's approval.

## 3. High-level architecture

```text
Browser / PWA
    |  HTTPS (reverse proxy, TLS)
    v
Next.js server (UI, Route Handlers, SSE endpoint)
    |
    v
Application Services / Repositories
    |                 |                     |
    v                 v                     v
PostgreSQL       Telegram Bot          Worker process
(Docker)         Webhook               (outbox delivery, reminders,
    |                                    recurrence, expiry checks)
    +---- LISTEN/NOTIFY -> SSE fan-out to authorized family subscribers
    |
Filesystem volume: temporary voice uploads
```

Deployment units (Docker Compose): `web` (Next.js, `next start`), `worker` (Node.js process sharing `src/server`), `db` (PostgreSQL), `proxy` (reverse proxy with automatic TLS). The `web` and `worker` services are built from the same image.

## 4. Suggested project structure

```text
src/
  app/
    (auth)/
    (app)/
    api/v1/
    invite/[token]/
  components/
    ui/
    layout/
    shared/
  modules/
    auth/
    families/
    shopping/
    inventory/
    tasks/
    calendar/
    reminders/
    finance/
    notes/
    activity/
    voice/
    notifications/
  server/
    db/
    auth/
    services/
    repositories/
    integrations/
    jobs/
  lib/
    validation/
    dates/
    errors/
    utils/
  hooks/
  types/
drizzle/
  migrations/
docs/
tests/
  unit/
  integration/
  e2e/
```

Keep UI, validation, business services, repositories, and integrations separate. Avoid unnecessary abstraction, but do not mix SQL queries and business rules into React components.

## 5. Authentication

### 5.1 Telegram Login/OIDC

This is a normal web PWA. Use the current official Telegram Login/OIDC flow for web authentication.

Flow:
1. The client starts the login process.
2. The server generates cryptographically secure `state` and `nonce`.
3. The user authenticates with Telegram.
4. The server handles the callback.
5. The server validates the response/token, issuer, audience, signature, state, nonce, expiry, and required claims.
6. The server finds or creates the application user.
7. The server creates its own application session.
8. The browser receives only an HttpOnly cookie; never store the session token in localStorage.

Do not use Telegram Mini App `initData` for PWA authentication.

Implementation (Phase 2, `src/server/auth/`):
- Endpoints from Telegram's discovery document: issuer `https://oauth.telegram.org`, `/auth`, `/token`, `/.well-known/jwks.json`. Authorization code flow with PKCE `S256`, scopes `openid profile`. The client secret is sent with HTTP Basic auth.
- The exchange and ID token validation are implemented with `jose` (not a generic OIDC client) to keep every check explicit: signature against the cached remote JWKS (key rotation supported), algorithm allow-list `RS256`, `iss`, `aud` = bot ID, `exp`/`iat` with 60 s tolerance, required `sub`.
- `state`, `nonce`, the PKCE verifier, and the return path live in an encrypted (`A256GCM`, key derived from `AUTH_SECRET`) HttpOnly cookie for 10 minutes. `state` is compared in constant time.
- `nonce`: Telegram does not document it. It is always sent and strictly verified when the ID token contains it; when absent, `state` + PKCE protect the flow and the callback logs that no nonce was returned.
- Claims: `sub` → `users.telegram_sub`; `id` (from `profile`) → `users.telegram_user_id` (Telegram documents `sub` and `id` as different values). The `telegram:bot_access` scope is deferred to Phase 8.
- Redirect URI: `<NEXT_PUBLIC_APP_URL>/api/v1/auth/telegram/callback`, registered in @BotFather. Telegram's examples use HTTPS only; local testing uses an HTTPS tunnel.
- Development login: `POST /api/v1/auth/dev-login` exists for local development and E2E tests only. It requires `ENABLE_DEV_LOGIN=true`; environment validation refuses to start when it is combined with `APP_ENV=production`. `APP_ENV` (not `NODE_ENV`, which `next start` always sets to `production`) identifies the real production deployment.

### 5.2 Sessions

- Generate a cryptographically random session token.
- Store only its hash in the database.
- Cookie flags: `HttpOnly`, `Secure` in production, `SameSite=Lax`, `Path=/`.
- Enforce expiration and support revocation.
- Rotate the session after login and relevant security events.

Implementation (Phase 2):
- 32-byte random token; SHA-256 hash stored in `user_sessions.token_hash`. A new session is created on every sign-in.
- Cookie `__Host-fh_session` (`Secure`) when `NEXT_PUBLIC_APP_URL` is HTTPS; `fh_session` on plain-HTTP local development and E2E.
- 30-day sliding expiry: the database expiry is pushed forward at most once a day when the session is used; `src/proxy.ts` refreshes the browser cookie lifetime on GET navigations (the database remains the source of truth for expiry and revocation).
- Logout revokes the session in the database and clears the cookies.
- Server Components read the session inside `<Suspense>` boundaries (required by Cache Components); `getCurrentAuth()` is memoized per request.
- CSRF: `SameSite=Lax` plus an `Origin` check for all state-changing API requests (`withApiHandler`).
- The active family is a cookie preference (`fh_family`), re-verified against memberships on every request.

### 5.3 Telegram Bot integration

The user must start the bot with `/start` before the bot can send private messages. Store the verified Telegram chat connection only after a secure account-linking process.

Implemented in Phase 8 (`src/server/telegram/`):
- Linking: the app creates a one-time token (only its SHA-256 hash is stored, 10-minute expiry) and opens `https://t.me/<bot>?start=<token>`; `/start <token>` in a private chat creates `telegram_connections`. A user who signed in with Telegram can link only the same Telegram account (`users.telegram_user_id`), so a forwarded link cannot attach someone else's chat; a Telegram account linked to another user is refused.
- Updates arrive by webhook on deployed servers and by long polling in the worker locally (`TELEGRAM_BOT_MODE`); both go through `handleTelegramUpdate`, which records the update ID first and releases it if handling fails.
- The bot only answers users who wrote to it and sends notifications only to linked, non-blocked chats; a 403 marks the connection blocked.

Webhook requirements:
- Verify Telegram's webhook secret header.
- Deduplicate update IDs.
- Never trust callback data as authorization.
- Map Telegram identities to application users through a verified linking process.
- Execute commands as the mapped user and verify family membership.

## 6. Authorization and data isolation

- Every family-owned record has `family_id`.
- Every server request verifies that the current user belongs to the requested family.
- Never treat a client-provided `family_id` as proof of access.
- Repositories must scope family queries explicitly.
- Private records use `owner_id` and `PRIVATE` visibility.
- The database is reachable only from the server's private Docker network; it is never exposed to the browser or the public internet.
- Use separate database roles: a migration role (DDL) and a least-privilege application role (DML only). The application role has only `INSERT`/`SELECT` on `activity_logs` so the log is append-only at the database level.
- Membership checks in the service layer are the primary access control. Row-level security may be added later as defense in depth; it never replaces server checks.
- Realtime streams must enforce the same family boundaries.
- Private notes must never be broadcast to other family members.

## 7. Realtime

Realtime is useful for:
- shopping lists/items;
- inventory summaries and movements;
- tasks/comments;
- calendar events;
- in-app notifications.

Implementation:
- After a committed change, the service issues `pg_notify` (inside the same transaction, so it fires only on commit) with a minimal payload: family ID, entity type, entity ID, and change type. Never include private content in notifications.
- Each `web` instance holds one dedicated `LISTEN` connection and fans events out to its open SSE connections.
- The SSE endpoint authenticates the session and verifies family membership when the stream opens, re-checks membership periodically, and delivers only events for that family. Events about `PRIVATE` records are delivered only to their owner.
- Clients treat events as invalidation signals and refetch data through the regular API, which applies all access checks.
- Clients reconnect with backoff and refetch after reconnecting (events may be missed while disconnected).
- One stream per active family; close the old stream when switching families.
- `pg_notify` payloads are limited to 8000 bytes; keep payloads small. Scaling to multiple `web` instances works because each instance listens independently.

## 8. Inventory transactions

All inventory operations must run atomically:
1. Verify authenticated user and family membership.
2. Check the idempotency key.
3. Lock affected lots or use a safe concurrency strategy.
4. Validate available quantity.
5. Insert inventory movement records.
6. Update lot balances.
7. Insert required activity and notification outbox records (`logActivity` in `src/server/repositories/activity.repository.ts`, Phase 9; private records are not logged).
8. Commit.

FIFO order: `received_at`, then `created_at`, consuming only lots with positive remaining quantity. A single consumption may create movements against multiple lots in one transaction.

Implementation (Phase 5): each user action is one row in `inventory_operations`, which owns the idempotency key; its movements reference it. Lots are locked with `SELECT … FOR UPDATE` in FIFO order before the available quantity is checked, so concurrent consumptions never oversell. Quantity arithmetic uses exact integer thousandths. Activity and notification outbox records are added with the modules that need them (Phases 8–9).

## 9. Notifications and background jobs

User-facing HTTP requests must not wait for Telegram or Web Push delivery.

Transactional outbox:
- The business transaction inserts an outbox event.
- A worker claims due events using a safe lock/lease strategy.
- The worker sends the notification.
- The worker records status, attempt count, and next retry time.
- Reprocessing must not send duplicate notifications.

Scheduled jobs:
- reminders;
- recurring tasks/events;
- expiring inventory checks;
- outbox retry processing;
- deletion of expired temporary voice files.

Implemented in Phase 6: the `notification_outbox` table and transactional enqueueing of task events (`DATABASE.md` §4 and §7).

Implemented in Phase 7: the worker process (`src/worker/index.ts`, `npm run worker`; `--once` runs a single pass). Every 15 seconds it runs `src/server/jobs/notifications.job.ts`: (1) due `event_reminders` become outbox events and move to the next occurrence (reminders for occurrences that already started are skipped); (2) due outbox events are delivered to the in-app inbox (`notifications`). Each unit of work is one transaction that claims its row with `FOR UPDATE SKIP LOCKED`; `notifications.outbox_id` is unique, so an event is delivered once even if it is processed again. Delivery reloads the subject and skips deleted or closed subjects and recipients who left the family. Failures are retried with exponential backoff (1, 2, 4, 8 minutes), then marked `FAILED`. Since Phase 8 delivery has three steps: (1) claim the event, write the in-app notification and mark it `PROCESSING` (one transaction; a stale `PROCESSING` lease of 5 minutes is taken over); (2) send to Telegram and Web Push outside the transaction, recording each target in `notification_deliveries` and skipping targets already `SENT`; (3) mark the event `SENT`, or `RETRY` with backoff when a channel failed temporarily (Telegram 429/5xx/network, push 429/5xx/network). Permanent failures are recorded and not retried; gone push subscriptions are deactivated. A crash between sending and recording can repeat one external message (at-least-once for external channels). Translations in the worker use `use-intl/core`. Locally the worker runs with `tsx --conditions=react-server` so that `server-only` modules load outside Next.js; the production image runs an esbuild bundle built with the same condition (`scripts/bundle-runtime.mjs` → `dist/worker.mjs`), next to the standalone Next.js server, so a 1 GB server needs neither tsx nor the full `node_modules` (docs/DEPLOYMENT.md). Recurring task instances are created when the previous instance is closed, inside that transaction, so no scheduled job is needed for them.

Phase 12C (`src/server/jobs/schedules.job.ts`, `notification-content.ts`): each tick also (1) gives birthday reminders without a next time their first one; (2) inserts clock-driven outbox events — `TASK_OVERDUE` for open tasks with reminders after their due day and `DAILY_DIGEST` at each member's summary time — with one idempotency key per slot, inserted only if absent, so a slot is never sent twice and a slot more than 30 minutes late is skipped. Adding shopping items queues one `SHOPPING_ADDED` event per other member, collected for 5 minutes. Delivery applies the recipient's quiet hours (family time zone): due-date reminders are dropped, other events keep their in-app copy at once and are held for Telegram and Web Push until the quiet hours end (`RETRY` without counting an attempt). Telegram messages carry action buttons: «✓ Сделано», «Через час», «Завтра» on task reminders, «✓ Готово» and the same snooze buttons on personal reminders, «Показать список с ✓» on new shopping items, «✓ <task>» in the summary. A pressed button is replaced by the outcome («✓ Сделано», «⏰ Отложено до 14:30»); the callback ID is the idempotency key.

Jobs run in the dedicated `worker` process, not in HTTP request handlers. Claim work with `SELECT ... FOR UPDATE SKIP LOCKED` (or leases) so that several worker instances or restarts never process the same item twice. If any internal job endpoint is exposed over HTTP, protect it with a secret and rate limits.

## 9.1 File storage

Wish photos (2026-12) are stored in PostgreSQL (`wishlist_item_images`, `bytea`), not on disk: they are backed up and restored with everything else, and access checks are those of family data. The phone downsizes a photo to a 1600 px JPEG before upload; the server decodes it with `sharp` (JPEG, PNG, WebP only; ~40 MP input limit; concurrency 1 and no cache for the 320 MB `web` container), auto-rotates it, and stores WebP full (≤1280 px) and thumb (≤480 px) without metadata — about 150 KB per wish. Every daily `pg_dump` copies all photos again (≈25 MB per 150 wishes, ≈350 MB over the 14 kept days); if that grows too much, photos can move to files on a volume later without data loss.


Temporary voice uploads are stored on a Docker volume outside the web root, under generated (non-guessable) file names. Files are served only through authorized server endpoints, never as static files. The worker deletes files after their retention period and marks the related `voice_requests` as `EXPIRED`.

## 10. PWA behavior

- Provide manifest, icons, theme colors, and service worker.
- Cache the application shell and safe static assets.
- Do not cache private API responses by default.
- Offline editing, queued mutations, and conflict synchronization are out of MVP.
- Show a clear offline/network error state.

Implementation (Phase 11): `src/app/manifest.ts` (name, standalone display, theme colors, 192/512 and maskable icons generated by `scripts/generate-icons.mjs`), `src/app/icon.svg` and `apple-icon.png`. `public/sw.js` is registered on every page (`ServiceWorkerRegister`); it caches only the self-contained `/offline` page and serves it when a page navigation fails; API responses and other assets are never cached. It also handles Web Push.

## 11. Localization

- Russian (`ru`) is the default locale.
- Keep UI strings in a centralized localization layer.
- Use stable translation keys rather than embedding user-facing copy in business logic.
- Format dates, numbers, and currency using the selected locale and timezone.
- Keep database enum values and API identifiers language-neutral (English).
- Do not translate code identifiers, database columns, or API paths.

Implementation (Phase 0): `next-intl` without locale-prefixed URLs. Messages live in `messages/<locale>.json` (`ru.json` is the source of truth and defines the type of message keys). Locale configuration is in `src/i18n/config.ts`; per-request locale resolution is in `src/i18n/request.ts` (currently always `ru`; later from `user_settings.locale`). API error responses carry stable `code` values; user-facing text for them is resolved on the client through the localization layer.

## 11.1 Framework notes (Next.js 16)

- `cacheComponents` and `partialPrefetching` are enabled. Data access is dynamic by default; route handlers that must not be prerendered call `connection()` or read request data.
- Request interception uses `proxy.ts` (formerly `middleware.ts`).
- `src/instrumentation.ts` validates server environment variables at startup (`src/server/env.ts`, Zod).
- `src/proxy.ts` assigns a server-generated `x-request-id` to every `/api/*` request.
- Route handlers are wrapped with `withApiHandler` (`src/server/api/handler.ts`): request-scoped pino logger, `AppError` → response envelope, generic 500 for unexpected errors.
- Database access: `src/server/db/` (postgres.js client, Drizzle schema) and `src/server/repositories/` (family-scoped queries; multi-row writes run in transactions). Repository functions accept a `DbExecutor`, so services can compose them inside one transaction.
- Input validation helpers: `src/lib/validation/http.ts`.
- Linting runs through the ESLint CLI (`next lint` no longer exists).

## 12. Deployment and observability

Environments: local (PostgreSQL in Docker on the developer machine), optional staging, production (Netherlands VPS). Document environment variables in `.env.example`.

Production:
- Docker Compose with `web`, `worker`, `db`, `backup`, and `proxy` services; one application image for web, worker and migrations (`Dockerfile`).
- Reverse proxy terminates TLS (automatic certificates) and supports long-lived SSE connections (no response buffering).
- Only ports 80/443 (and SSH) are open; PostgreSQL is not published.
- Apply migrations with the migration role as a separate deployment step before switching to the new version. Document rollback.
- Secrets live in a server-side env file readable only by the deployment user, never in the repository.
- Daily `pg_dump` backups stored off-server, plus the voice volume if needed; restoration is tested regularly.
- SSH access with keys only, a non-root deployment user, automatic security updates, and a firewall.

Use structured logs and request IDs. Never log session tokens, Bot Tokens, OIDC secrets, private note contents, or raw audio.

Implementation (Phase 11, see `docs/DEPLOYMENT.md`):
- Security headers for every response (`next.config.ts`): same-origin Content Security Policy (inline scripts allowed for Next.js hydration and the theme script), `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`, a restrictive `Permissions-Policy` (the microphone must be allowed again for voice input). Since the barcode scanner (2026-12) `script-src` includes `'wasm-unsafe-eval'` — WebAssembly compilation only; JavaScript `eval` stays forbidden — and `Permissions-Policy` allows `camera=(self)`. The recognition engine (`zxing_reader.wasm` from `zxing-wasm`) is copied to `public/vendor/zxing/` before `dev` and `build` (`scripts/copy-zxing-wasm.mjs`) and served from our origin; camera frames are decoded on the phone and never uploaded. The server's only outbound request for it goes to Open Food Facts (`src/server/integrations/open-food-facts.ts`) with the barcode digits and a generic `User-Agent`. Caddy adds HSTS.
- Telegram profile photos (`users.photo_url`, from the OIDC `picture` claim) are shown through the Next.js image optimizer (`/_next/image`): `images.remotePatterns` allows only Telegram photo hosts, the page stays same-origin under the CSP, and browsers never contact Telegram. `src/lib/avatar.ts` keeps the same list for the client and falls back to initials for any other URL; a unit test keeps both lists equal.
- In-memory rate limits for sign-in, invitation acceptance and Telegram link tokens (one `web` instance; a shared store is needed for several).
- Heartbeats in `service_heartbeats` (worker every tick, backup after each success) reported by `/api/v1/health`; `?strict=1` for external uptime monitoring.
- `backup` service: daily `pg_dump` with retention, `restore.sh`, verified by `scripts/backup-restore-check.sh`.
- Container log rotation (10 MB × 5).
- The access-control audit (`tests/e2e/access-audit.spec.ts`) enumerates every route handler from the file system and checks anonymous and cross-family access, including the SSE stream.
