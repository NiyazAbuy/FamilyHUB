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

Requirements: Node.js 22 (see `.nvmrc`) and npm 10+.

```bash
npm ci
cp .env.example .env.local      # adjust values if needed
npm run dev                     # http://localhost:3000
```

Health check: `GET http://localhost:3000/api/v1/health`.

Phase 0 needs no external services. From Phase 1, local development needs Docker Desktop to run PostgreSQL. Later phases add a Telegram bot and other integrations; their variables are listed (commented out) in `.env.example`.

## Scripts

| Command                                   | Description                                                    |
| ----------------------------------------- | -------------------------------------------------------------- |
| `npm run dev`                             | Development server                                             |
| `npm run build` / `npm run start`         | Production build / server                                      |
| `npm run lint`                            | ESLint                                                         |
| `npm run typecheck`                       | Generate route types and run `tsc --noEmit`                    |
| `npm run format` / `npm run format:check` | Prettier write / check                                         |
| `npm test`                                | Unit and integration tests (Vitest)                            |
| `npm run test:e2e`                        | E2E tests (Playwright; builds and starts the app on port 3100) |
| `npm run check`                           | Lint, typecheck, format check, and unit tests                  |

Before the first E2E run, install the browser: `npx playwright install chromium`.

## Project structure

```text
src/
  app/              routes, layouts, API route handlers (/api/v1/*)
  components/ui/    shadcn/ui primitives
  i18n/             locale config and next-intl request config
  lib/              shared helpers (API response envelope, utils)
  server/           server-only code (environment validation; later db, auth, services)
  instrumentation.ts  startup checks (environment validation)
messages/           UI translations (ru.json is the source of truth)
tests/
  unit/             Vitest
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
