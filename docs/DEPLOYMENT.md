# Deployment (VPS, Docker Compose)

Staging/production runs on the Netherlands VPS with `compose.prod.yaml`:

| Service | Role |
|---|---|
| `db` | PostgreSQL 18; not published, reachable only on the internal network |
| `migrate` | applies pending migrations with the owner role, then exits |
| `web` | Next.js server (health check: `/api/v1/health`) |
| `worker` | reminders and notification delivery; writes a heartbeat every 15 s |
| `backup` | daily `pg_dump` into `./backups` on the host, 14 days kept |
| `proxy` | Caddy: HTTPS with automatic certificates for `APP_DOMAIN`, SSE without buffering |

All containers restart automatically (`restart: unless-stopped`) and their logs rotate at 10 MB × 5 files.

In the commands below, `dc` means `docker compose -f compose.prod.yaml --env-file .env.production`.

## Requirements

- Docker Engine with the Compose plugin on the server.
- A domain whose A record points to the server (currently `sitdikhub.duckdns.org` → `89.124.78.143`).
- Ports 80 and 443 free on the server (stop any other web server first) and open in the provider firewall.

## Server preparation (once)

Run as root on a fresh server, then work as the `deploy` user only.

1. Create the deployment user and give it SSH keys:
   ```sh
   adduser --disabled-password deploy
   usermod -aG docker deploy
   mkdir -p /home/deploy/.ssh && cp ~/.ssh/authorized_keys /home/deploy/.ssh/
   chown -R deploy:deploy /home/deploy/.ssh && chmod 700 /home/deploy/.ssh
   ```
2. SSH keys only, no root login — in `/etc/ssh/sshd_config`: `PasswordAuthentication no`, `PermitRootLogin no`, `KbdInteractiveAuthentication no`; then `systemctl restart ssh`. Check a key login in a second terminal before closing the first one.
3. Firewall — only SSH, HTTP and HTTPS:
   ```sh
   ufw default deny incoming && ufw default allow outgoing
   ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp
   ufw enable
   ```
   Docker publishes only the `proxy` ports; PostgreSQL has no published port.
4. Automatic security updates: `apt install unattended-upgrades && dpkg-reconfigure -plow unattended-upgrades`.
5. Optional: `apt install fail2ban` for SSH brute-force protection.

## First deployment

1. Copy the repository to the server (for example `git clone` into `/opt/familyhub`, owned by `deploy`).
2. `cp .env.production.example .env.production`, fill in every value, `chmod 600 .env.production`. Generate secrets with `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`. Never commit `.env.production`.
3. Build and start: `dc up -d --build`. `migrate` runs first; `web` and `worker` start after it succeeds. Caddy obtains the certificate on the first HTTPS request.
4. Check: `dc ps` (every service `running`/`healthy`, `migrate` `exited (0)`) and `https://<APP_DOMAIN>/api/v1/health?strict=1` (`200` once the worker and the first backup have reported).

## Telegram

1. In @BotFather: set the bot domain (`/setdomain`) to `APP_DOMAIN` and register `https://<APP_DOMAIN>/api/v1/auth/telegram/callback` as the Login redirect URL.
2. With `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` and `TELEGRAM_BOT_MODE=webhook` set, register the webhook and the command menu:
   ```sh
   dc run --rm worker node_modules/.bin/tsx --conditions=react-server src/server/telegram/setup.ts
   ```
   The webhook is `https://<APP_DOMAIN>/api/v1/webhooks/telegram`; every call must carry the secret header.
3. One bot serves either the server (webhook) or a local machine (polling), not both. Local polling requires removing the webhook (`npm run telegram:setup -- --polling`); run the setup above again on the server afterwards.

## Updating to a new version

```sh
cd /opt/familyhub
dc run --rm backup sh /scripts/backup.sh          # 1. backup before the update
docker tag familyhub-app:latest familyhub-app:previous   # 2. keep the running image for rollback
git fetch && git checkout <tag-or-commit>      # 3. the version to deploy
dc up -d --build                               # 4. build, migrate, restart web and worker
dc ps && curl -fsS https://<APP_DOMAIN>/api/v1/health
```

Migrations are applied by `migrate` before `web` and `worker` start; if a migration fails, the old containers keep running and nothing is switched.

## Rollback

1. Return to the previous image without rebuilding:
   ```sh
   docker tag familyhub-app:previous familyhub-app:latest
   dc up -d --no-build web worker
   git checkout <previous-tag-or-commit>        # keep the files in sync with the image
   ```
2. Migrations are forward-only. A release whose migrations only add tables or columns can be rolled back with step 1. If the new version changed or removed data, restore the backup taken before the update (next section).

## Backups

- `backup` makes a backup right after it starts and then every day at `BACKUP_HOUR_UTC` (default 01:00 UTC = 04:00 Moscow) into `./backups/familyhub-<date>-<time>.dump` (PostgreSQL custom format, compressed). Each dump is checked with `pg_restore --list` before it replaces anything. Backups older than `BACKUP_KEEP_DAYS` (default 14) are deleted.
- After each successful backup the service records a heartbeat; `/api/v1/health` reports it as `services.backup`.
- Manual backup: `dc run --rm backup sh /scripts/backup.sh`.
- **Keep a copy off the server.** For example, from your own computer once a week:
  ```sh
  scp deploy@<server>:/opt/familyhub/backups/familyhub-*.dump ./familyhub-backups/
  ```
  A backup that exists only on the VPS is lost together with the VPS.

## Restore from a backup

```sh
dc stop web worker                                       # 1. nobody writes during the restore
dc run --rm backup sh /scripts/restore.sh /backups/familyhub-<date>-<time>.dump
dc up -d                                                 # 2. migrate applies anything newer, then web and worker start
```

`restore.sh` re-creates the database with the same owners and privileges (the application role stays DML-only and the activity log stays append-only). To test a backup without touching the live database, restore it under another name: `restore.sh <file> familyhub_restore_test`, then drop that database.

The procedure is verified locally with `sh scripts/backup-restore-check.sh`: it backs up the development database, restores it into a scratch database, compares the row counts of every table, and checks the application role's privileges.

## Monitoring

- `GET /api/v1/health` — `200` while the web server reaches the database; `services.worker` and `services.backup` are `ok`, `stale` (worker: no heartbeat for 2 minutes; backup: none for 26 hours) or `unknown`. The container health check uses this endpoint.
- `GET /api/v1/health?strict=1` — `503` unless the worker and the backups are healthy. Point an external uptime monitor at it (for example UptimeRobot, free plan, HTTP check every 5 minutes, notifications to Telegram or e-mail), so you learn about problems even when the server is completely down.
- Logs are structured JSON (pino) with request IDs; secrets, cookies and tokens are redacted. `dc logs -f --since 1h web worker`.
- Disk space: `df -h` and `du -sh /opt/familyhub/backups` from time to time.

## Useful commands

- Status: `dc ps`
- Logs: `dc logs -f web worker` (add `backup`, `proxy` as needed)
- One worker pass: `dc run --rm worker node_modules/.bin/tsx --conditions=react-server src/worker/index.ts --once`
- Database shell (owner role): `dc exec db psql -U familyhub_owner -d familyhub`
- Response times (staging with the development login only, never production): `node scripts/perf-check.mjs <url>`
