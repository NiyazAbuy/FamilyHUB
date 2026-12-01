# Deployment (VPS, Docker Compose)

Staging/production runs on the Netherlands VPS with `compose.prod.yaml`: `db` (PostgreSQL 18, not published), `migrate` (applies migrations, then exits), `web` (Next.js), `worker` (reminders, notification delivery), `proxy` (Caddy: HTTPS with automatic certificates for `APP_DOMAIN`). Hardening (firewall, SSH key-only access, backups, monitoring) is part of Phase 11.

## Requirements

- Docker Engine with the Compose plugin on the server.
- A domain whose A record points to the server (currently `sitdikhub.duckdns.org` → `89.124.78.143`).
- Ports 80 and 443 free on the server (stop any other web server first) and open in the provider firewall.

## First deployment

1. Copy the repository to the server (for example `git clone` into `/opt/familyhub`).
2. `cp .env.production.example .env.production` and fill in every value. Generate secrets with `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`. Never commit `.env.production`.
3. Build and start:
   ```sh
   docker compose -f compose.prod.yaml --env-file .env.production up -d --build
   ```
   `migrate` runs first; `web` and `worker` start after it succeeds. Caddy obtains the certificate on the first HTTPS request.
4. Check: `docker compose -f compose.prod.yaml --env-file .env.production ps` and `https://<APP_DOMAIN>/api/v1/health`.

## Telegram

1. In @BotFather: set the bot domain (`/setdomain`) to `APP_DOMAIN` and register `https://<APP_DOMAIN>/api/v1/auth/telegram/callback` as the Login redirect URL.
2. With `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` and `TELEGRAM_BOT_MODE=webhook` set, register the webhook and the command menu:
   ```sh
   docker compose -f compose.prod.yaml --env-file .env.production run --rm worker \
     node_modules/.bin/tsx --conditions=react-server src/server/telegram/setup.ts
   ```
   The webhook is `https://<APP_DOMAIN>/api/v1/webhooks/telegram`; every call must carry the secret header.
3. One bot serves either the server (webhook) or a local machine (polling), not both. Local polling requires removing the webhook (`npm run telegram:setup -- --polling`); run the setup above again on the server afterwards.

## Updates

```sh
git pull
docker compose -f compose.prod.yaml --env-file .env.production up -d --build
```

## Useful commands

- Logs: `docker compose -f compose.prod.yaml --env-file .env.production logs -f web worker`
- One worker pass: `... run --rm worker node_modules/.bin/tsx --conditions=react-server src/worker/index.ts --once`
- Database shell (owner role): `... exec db psql -U familyhub_owner -d familyhub`
