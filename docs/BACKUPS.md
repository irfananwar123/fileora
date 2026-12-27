# Database backups and restore

Fileora stores durable application state in its database: users, jobs, events,
settings, mobile sessions, billing orders/events and subscription audit
history. Local development uses SQLite; production uses PostgreSQL
(`DATABASE_URL`, Supabase).

Backups are **logical snapshots** created by `scripts/backup.py` and restored by
`scripts/restore.py`. Each backup is a gzip-compressed JSON document containing
every application table, an internal SHA-256 content checksum, and a `.sha256`
sidecar for the compressed file. Writing and restoring are transactional and
verified.

## Scope: why upload files are not backed up

Uploaded sources and converted outputs under `FILEORA_UPLOAD_ROOT` are
deliberately **not** included:

- They expire automatically after the retention period (24 hours by default),
  as stated in the product UI.
- They are regenerable from the user's original document and temporary by
  design.
- Copying them into long-lived backups would extend the lifetime of sensitive
  user documents and require a second restore path.

Only the database is durable state. Keep `FILEORA_UPLOAD_ROOT` on fast local or
ephemeral storage as today.

Tables included, in foreign-key order: `users`, `settings`, `events`, `jobs`,
`mobile_sessions`, `billing_orders`, `billing_events`,
`subscription_audit_log`. When adding a table, add it to `TABLE_ORDER` in
`fileora/backups.py` and extend `tests/test_backups.py`.

## Frequency and retention

Recommended baseline:

| Setting | Value |
| --- | --- |
| Frequency | Daily at 02:30 (server local time or UTC) |
| Scheduled retention | 14 daily backups (14-day restore window) |
| Extra manual backup | Before every schema migration, deploy or bulk admin action |
| Restore drill | Monthly (or at least quarterly) into a scratch database |

Adjust frequency/retention to your recovery point objective (RPO). A daily
backup means up to 24 hours of data can be lost; run more frequently if that is
unacceptable. `--keep N` prunes the oldest `fileora-backup-*.json.gz` files and
their `.sha256` sidecars only; pre-restore safety backups are never pruned.

## Automation

The backup job must run somewhere that can reach PostgreSQL and write to
private storage. This repository is **public**, so do not upload database
backups as GitHub Actions artifacts and do not commit them. Render's free web
service has an ephemeral filesystem, so a cron job on the same service would
lose backups on redeploy. Run the scheduler on an admin machine/server and point
the output directory at private, access-controlled, encrypted storage (for
example a restricted folder synced to a private drive, or an encrypted backup
volume).

Provide the connection string as a secret environment variable
(`DATABASE_URL`) or in a protected env file; never put it on a command line or
in the repository. The script prints only metadata (file paths, row counts,
SHA-256), never credentials.

### Linux/macOS cron

Create a protected wrapper outside the repository, for example
`/etc/fileora/backup.sh` (mode `700`, owned by the backup user):

```bash
#!/usr/bin/env bash
set -euo pipefail
export DATABASE_URL="$(cat /etc/fileora/database-url)"   # file mode 600
export FILEORA_DB_SSLMODE="require"
cd /srv/fileora
exec python3 scripts/backup.py --output-dir /var/backups/fileora --keep 14
```

Then schedule it daily and alert on non-zero exit:

```cron
30 2 * * * /etc/fileora/backup.sh >> /var/log/fileora-backup.log 2>&1
```

Use a logrotate rule for the log (the script writes metadata only). Send cron
failures to a monitored address.

### Windows Task Scheduler

Keep the URL in a protected file, not in the task action:

```powershell
# C:\fileora-ops\backup.ps1  (restrict ACLs to the backup account)
$env:DATABASE_URL = (Get-Content 'C:\fileora-ops\database-url.txt' -Raw).Trim()
Set-Location 'C:\fileora'
python scripts\backup.py --output-dir 'D:\FileoraBackups' --keep 14
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
```

Register a daily task at 02:30 that runs `powershell.exe -NoProfile -File
C:\fileora-ops\backup.ps1` under a dedicated account, and configure Task
Scheduler to alert on failure. For SQLite deployments, omit `DATABASE_URL` and
pass `--sqlite-path <path-to-fileora.db>`.

### Monitoring the backup job

- Treat any non-zero exit as a backup failure (alerts should fire).
- Alert if no new `fileora-backup-*.json.gz` has appeared in 26 hours.
- Check free disk space; old backups are pruned only after a new verified
  backup succeeds.
- Periodically copy a backup off the primary machine so disk loss or ransomware
  does not remove both live data and backups.

## Manual backup

PostgreSQL (reads `DATABASE_URL`, or pass `--database-url` in a protected
shell):

```bash
python scripts/backup.py --output-dir instance/backups --keep 14
```

SQLite (local development):

```bash
python scripts/backup.py --sqlite-path instance/fileora.db --output-dir instance/backups --keep 14
```

The command exits `0` only after writing, re-reading and verifying the backup.
It prints JSON metadata including the backup path, sidecar path, SHA-256 and row
counts. Treat the `.json.gz` and `.sha256` files as sensitive data.

## Restore procedure

The restore replaces **all rows** in the application tables with the backup's
contents in a single transaction. It first verifies the backup and takes an
automatic pre-restore safety snapshot of the current target, then deletes and
reinserts rows. Any failure rolls the whole restore back. A target database must
already have the current Fileora schema; the restore refuses missing tables or
columns.

1. **Freeze writes.** Put the service in maintenance (for example, scale the
   Render web service to zero or block traffic at the proxy) and confirm no
   worker/process is writing. Local: stop `python app.py`.
2. **Stage the backup.** Download/copy both `fileora-backup-*.json.gz` and its
   `.sha256` sidecar into a protected working directory. Never restore directly
   from an untrusted location.
3. **Run a dry run** against the intended target. This verifies checksums and
   prints row counts without changing anything:

   ```bash
   export DATABASE_URL="$(cat /etc/fileora/database-url)"   # or use --database-url
   python scripts/restore.py /secure/path/fileora-backup-YYYYMMDDTHHMMSSffffffZ.json.gz --dry-run
   ```

   For SQLite add `--sqlite-path <path-to-fileora.db>`. To restore into a new
   empty database, apply the schema first by starting the current app once
   against that database (then stop it), or restore into the existing
   production database.
4. **Restore for real.** Add `--yes` (without it the command exits `2` and
   changes nothing). The command creates a
   `fileora-prerestore-*.json.gz` safety backup in `--safety-dir` (defaults to
   the backup's directory; usually `instance/backups`) and prints its path and
   SHA-256.

   ```bash
   python scripts/restore.py /secure/path/fileora-backup-....json.gz --yes
   ```

5. **Smoke test.** Start the app, check `GET /health`, sign in as a normal user
   and an admin, open the dashboard/admin console, confirm expected job/history
   data, and verify a small tool run completes. Check server logs for errors.
6. **Re-enable traffic.** Unblock the proxy/scale the service back up. Keep the
   pre-restore safety backup until the restore is confirmed and the retention
   window passes.
7. **Communicate if needed.** Changes written after the backup (new accounts,
   payments, jobs) are rolled back. If a security incident prompted the
   restore, rotate `FILEORA_SECRET_KEY` (invalidates web sessions) and review
   provider webhooks for missed payments.

### Undoing a restore

Every restore prints `safety_backup` (and `safety_backup_sha256`). To return to
the state immediately before the restore, repeat the restore procedure using
that `fileora-prerestore-*.json.gz` file (keep its sidecar next to it). Because
safety snapshots are not pruned, this works even after newer daily backups.

## Scheduled restore drill

At least monthly, prove the backups are usable without touching production:

1. Create a scratch PostgreSQL database (or use a temporary SQLite file).
2. Apply the current schema by starting the app once against the scratch
   database, then stop it.
3. Copy the newest production backup plus `.sha256` to a local protected
   folder and run `scripts/restore.py <file> --dry-run` with the scratch
   `DATABASE_URL`/`--sqlite-path`.
4. Run with `--yes` against the scratch target.
5. Start the app against the scratch database, sign in with a known test/admin
   account, verify dashboard/admin counts, and confirm `/health`.
6. Record the date, backup filename, row counts and outcome; delete the scratch
   database and local copies when done.

## Limitations and rollback plan

- Backup coverage is the database only (see scope above). There is no
  point-in-time recovery; RPO equals the backup interval.
- Backups are plain gzip JSON, not encrypted by the script. Protect them with
  encrypted storage/transport and strict permissions. Do not place them in git
  or public CI artifacts.
- Restore requires a schema compatible with the backup. Before any future
  schema migration, run a manual backup, apply the migration, and test the app;
  if the migration fails, roll the application back and restore the pre-change
  backup (or rely on the migration's documented down path if it is additive).
  The current additive migrations never drop tables/columns, so older backups
  restore into newer schemas as long as new columns are nullable or have
  defaults.
- PostgreSQL serial sequences for `events` and `subscription_audit_log` are
  reset after restore to `MAX(id) + 1`.
- Backup generation is O(database size); do not run it concurrently with large
  bulk imports without checking available memory/disk.
