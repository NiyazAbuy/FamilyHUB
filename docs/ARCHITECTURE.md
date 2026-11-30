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
| Database | PostgreSQL, managed through Supabase |
| ORM | Drizzle ORM |
| Realtime | Supabase Realtime with authorization |
| Storage | Supabase Storage for temporary voice files |
| Charts | Recharts |
| Tests | Vitest, Playwright |
| Hosting | Vercel + Supabase |
| Notifications | Telegram Bot API, Web Push, in-app |
| Scheduler | Supabase Cron or an external scheduler |

Verify current package compatibility before implementation.

## 3. High-level architecture

```text
Browser / PWA
    |
    v
Next.js UI
    |
    v
Route Handlers / Application Services
    |             |                 |
    v             v                 v
PostgreSQL     Telegram Bot       Notification Worker
(Supabase)     Webhook            / Scheduler
    |
    +---- Authorized Realtime channels
    |
    +---- Storage for temporary voice uploads
```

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

### 5.2 Sessions

- Generate a cryptographically random session token.
- Store only its hash in the database.
- Cookie flags: `HttpOnly`, `Secure` in production, `SameSite=Lax`, `Path=/`.
- Enforce expiration and support revocation.
- Rotate the session after login and relevant security events.

### 5.3 Telegram Bot integration

The user must start the bot with `/start` before the bot can send private messages. Store the verified Telegram chat connection only after a secure account-linking process.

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
- Enable RLS on tables exposed through Supabase client APIs.
- If server-side Drizzle uses service credentials, server membership checks remain mandatory; service credentials must never reach the browser.
- Realtime channels must enforce the same family boundaries.
- Private notes must never be broadcast to other family members.

## 7. Realtime

Realtime is useful for:
- shopping lists/items;
- inventory summaries and movements;
- tasks/comments;
- calendar events;
- in-app notifications.

Subscriptions must be scoped to the active family. Close old subscriptions when switching families.

## 8. Inventory transactions

All inventory operations must run atomically:
1. Verify authenticated user and family membership.
2. Check the idempotency key.
3. Lock affected lots or use a safe concurrency strategy.
4. Validate available quantity.
5. Insert inventory movement records.
6. Update lot balances.
7. Insert required activity and notification outbox records.
8. Commit.

FIFO order: `received_at`, then `created_at`, consuming only lots with positive remaining quantity. A single consumption may create movements against multiple lots in one transaction.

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
- outbox retry processing.

Protect internal job endpoints with secrets and rate limits.

## 10. PWA behavior

- Provide manifest, icons, theme colors, and service worker.
- Cache the application shell and safe static assets.
- Do not cache private API responses by default.
- Offline editing, queued mutations, and conflict synchronization are out of MVP.
- Show a clear offline/network error state.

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
- Linting runs through the ESLint CLI (`next lint` no longer exists).

## 12. Deployment and observability

Environments: local, preview/staging, production. Document environment variables in `.env.example`. Apply production migrations in a controlled manner. Configure regular backups and test restoration.

Use structured logs and request IDs. Never log session tokens, Bot Tokens, OIDC secrets, private note contents, or raw audio.
