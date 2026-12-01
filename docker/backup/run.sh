#!/bin/sh
# Backup scheduler for the `backup` service: one backup right after start,
# then every day at BACKUP_HOUR_UTC (default 01:00 UTC = 04:00 Moscow).
set -u

HOUR="${BACKUP_HOUR_UTC:-1}"

seconds_until_next_run() {
  now="$(date -u +%s)"
  today="$(date -u +%Y-%m-%d)"
  next="$(date -u -d "$today $HOUR:00:00" +%s)"
  if [ "$next" -le "$now" ]; then next=$((next + 86400)); fi
  echo $((next - now))
}

echo "backup scheduler started; daily at ${HOUR}:00 UTC"
sh /scripts/backup.sh || echo "backup failed"
while true; do
  sleep "$(seconds_until_next_run)"
  sh /scripts/backup.sh || echo "backup failed"
done
