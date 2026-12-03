# Family Hub

Private family organizer PWA: shopping, household inventory, tasks, calendar, reminders, notes, and manual expense tracking.

The documentation in `docs/` and `CLAUDE.md` is the source of truth for product and technical decisions.

## Language requirements — IMPORTANT

- All project documentation and instructions in this repository are written in English.
- The Family Hub application UI MUST be in Russian by default: navigation, buttons, labels, forms, validation messages, empty states, notifications, dates, and user-facing system messages.
- Keep the application architecture localization-ready so English can be added later. Do not expose internal translation keys to users.
- Claude Code MUST communicate with the user in Russian. Plans, clarifying questions, explanations, progress reports, error summaries, and completion reports must all be in Russian.
- Code identifiers, database names, API paths, comments intended for developers, and technical documentation should be in English.

## Tech stack

Next.js 16 (App Router, Cache Components), React 19, TypeScript (strict), Tailwind CSS v4, shadcn/ui (Base UI), next-intl, Zod, Vitest, Playwright. Planned: PostgreSQL (Docker), Drizzle ORM, Server-Sent Events with `LISTEN/NOTIFY`, Telegram Login (OIDC), Telegram Bot API, Web Push. Deployment: self-hosted VPS in the Netherlands with Docker Compose. See `docs/ARCHITECTURE.md`.

## Local setup

Requirements: Node.js 22 (see `.nvmrc`), npm 10+, and Docker Desktop (for PostgreSQL).

```bash
npm ci
cp .env.example .env.local      # local defaults match compose.yaml
npm run db:up                   # PostgreSQL 18 on 127.0.0.1:5433
npm run db:migrate              # apply migrations
npm run dev                     # http://localhost:3000
```

Health check: `GET http://localhost:3000/api/v1/health` (returns 503 if the database is unreachable).

The local database container creates two databases: `familyhub` (development) and `familyhub_test` (integration tests; wiped on every test run), plus two roles: `familyhub_owner` (migrations) and `familyhub_app` (application, DML only). Passwords in `compose.yaml` and `.env.example` are local-development defaults, not secrets. `npm run db:reset` deletes all local data and recreates the database.

### Signing in locally

Set `AUTH_SECRET` in `.env.local` (the command to generate one is in `.env.example`).

- **Development login** (no Telegram needed): set `ENABLE_DEV_LOGIN=true` and `APP_ENV=development`. The login page then shows a "Тестовый вход" form; any name creates or reuses a test user. Never enable this in production — the app refuses to start with `APP_ENV=production`.
- **Telegram login**: create a bot in @BotFather, open _Login Widget_, and copy the Client ID and Client Secret into `TELEGRAM_OIDC_CLIENT_ID` / `TELEGRAM_OIDC_CLIENT_SECRET`. Telegram requires an HTTPS redirect URL, so expose the dev server through a tunnel (for example `cloudflared tunnel --url http://localhost:3000`), set `NEXT_PUBLIC_APP_URL` to the tunnel URL, and register `<tunnel URL>/api/v1/auth/telegram/callback` (and the tunnel origin) as allowed URLs in @BotFather.

Later phases add a Telegram bot and other integrations; their variables are listed (commented out) in `.env.example`.

## Scripts

| Command                                   | Description                                                                                  |
| ----------------------------------------- | -------------------------------------------------------------------------------------------- |
| `npm run dev`                             | Development server                                                                           |
| `npm run build` / `npm run start`         | Production build / server                                                                    |
| `npm run worker`                          | Background worker: reminders and notification delivery (`-- --once` for a single pass)       |
| `npm run telegram:setup`                  | Register bot commands and the webhook (`-- --polling` removes the webhook)                   |
| `npm run vapid:generate`                  | Print a new VAPID key pair for Web Push                                                      |
| `npm run lint`                            | ESLint                                                                                       |
| `npm run typecheck`                       | Generate route types and run `tsc --noEmit`                                                  |
| `npm run format` / `npm run format:check` | Prettier write / check                                                                       |
| `npm test`                                | Unit tests (Vitest)                                                                          |
| `npm run test:integration`                | Integration tests against `familyhub_test` (requires `npm run db:up`)                        |
| `npm run test:all`                        | Unit and integration tests                                                                   |
| `npm run test:e2e`                        | E2E tests (Playwright; builds and starts the app on port 3100; requires a migrated database) |
| `npm run check`                           | Lint, typecheck, format check, and unit tests                                                |
| `npm run db:up` / `npm run db:down`       | Start / stop local PostgreSQL                                                                |
| `npm run db:generate`                     | Generate a migration from schema changes                                                     |
| `npm run db:migrate`                      | Apply migrations (migration role)                                                            |
| `npm run db:reset`                        | Delete local data, recreate the database, apply migrations                                   |
| `npm run db:seed`                         | Create the demo family «Демо-семья» with test members and data in every section (dev only)   |

`npm run db:seed -- --member "Имя"` also adds your development-login user (sign in once with that name first). The seed refuses to run with `APP_ENV=production`, and a second run changes nothing; use `npm run db:reset` for a fresh copy. The test members (Алия, Тимур, Амина) can sign in with the development login under their names.

Before the first E2E run, install the browser: `npx playwright install chromium`.

## Project structure

```text
src/
  app/              routes, layouts, API route handlers (/api/v1/*)
  components/ui/    shadcn/ui primitives
  i18n/             locale config and next-intl request config
  lib/              shared helpers (API envelope, errors, validation, request IDs)
  server/           server-only code: env, logger, api handler, db (client, schema), repositories
  proxy.ts          request ID assignment for /api/*
  instrumentation.ts  startup checks (environment validation)
drizzle/migrations/ SQL migrations (generated and custom)
docker/postgres/    database init scripts (roles, databases)
messages/           UI translations (ru.json is the source of truth)
tests/
  unit/             Vitest unit tests
  integration/      Vitest tests against the real test database
  e2e/              Playwright
docs/               product and technical documentation
```

## Localization

All user-facing strings live in `messages/ru.json` and are read through `next-intl` (`getTranslations` / `useTranslations`). Message keys are type-checked against `ru.json`. To add English later: add `messages/en.json`, extend `locales` in `src/i18n/config.ts`, and resolve the locale from user settings in `src/i18n/request.ts`.

## Documentation

- `CLAUDE.md` — mandatory instructions for Claude Code.
- `docs/PRD.md` — product requirements and acceptance criteria.
- `docs/ARCHITECTURE.md` — architecture and technology decisions.
- `docs/DATABASE.md` — PostgreSQL data model.
- `docs/API.md` — REST API contracts.
- `docs/DESIGN.md` — UX/UI specification and Russian localization requirements.
- `docs/DEPLOYMENT.md` — server deployment with Docker Compose.
- `docs/DEVELOPMENT_PLAN.md` — phased implementation plan and current status.

Build one phase at a time and verify it before starting the next.

## Agreed product decisions

- Platform: PWA, not a Telegram Mini App.
- Authentication: Telegram Login/OIDC for the web application.
- Family members have equal permissions for ordinary shared records.
- Shopping lists and full household inventory tracking with separate inventory lots.
- Advanced tasks: assignees, due dates, priorities, comments, checklists, recurrence, and statuses.
- Notifications: in-app, Web Push, and Telegram.
- Finance tracking is manual. Marking a shopping item as purchased must not automatically create an expense.
- Voice input in the first release is limited to shopping items and requires user confirmation.
- Light and dark themes.
- Basic offline support only for the application shell/static assets; offline data editing and synchronization are out of MVP.
