# SchoolMS database backup and recovery

This runbook describes the prototype's two recovery layers: Neon point-in-time recovery for recent mistakes, and a weekly encrypted logical backup with an isolated restore check.

## Configure the encrypted backup

The GitHub Actions workflow runs every Monday at 03:17 UTC and can also be started manually from **Actions → Database Backup and Restore Check → Run workflow**.

Before it can create a backup, add these repository secrets in **Settings → Secrets and variables → Actions**:

1. `SCHOOLMS_BACKUP_DATABASE_URL` — the direct, unpooled PostgreSQL connection string for the Neon production database, with SSL enabled. Do not paste this value into an issue, pull request, or chat.
2. `SCHOOLMS_BACKUP_ENCRYPTION_KEY` — a long, randomly generated passphrase from a password manager. Keep a separate copy in the school's approved password vault; without it, retained backup artifacts cannot be decrypted.

The workflow reads the live database and creates a compressed `pg_dump`. It restores that dump into a temporary PostgreSQL instance of the same major version, checks that the restored database has tables, encrypts the dump with AES-256, verifies the encrypted copy, and uploads only the encrypted file. The temporary database is removed when the run finishes. If either secret is missing, the run summary says that no backup was created.

By default, the workflow now requests 90 days of retention for each encrypted artifact. This is the maximum available for a public GitHub repository; repository or organization policy may impose a lower cap. To confirm or adjust the repository limit, open **Settings → Actions → General → Artifact and log retention**, set it to **90 days**, and save. The workflow's `retention-days: 90` setting applies to new artifacts only. Existing artifacts keep their original expiry date, so this does not extend backups already created.

A public repository cannot keep these workflow artifacts longer than 90 days. For retention beyond 90 days, copy each encrypted artifact to a separately approved off-site storage service with a retention/lifecycle policy (for example, an S3-compatible object store). Configure that destination's access and retention, then add a workflow upload step using short-lived credentials or repository secrets. Keep the encryption key separately in the school's password vault; never store it beside the backup. Choose the provider, retention period, and budget with the school before using real student data. Until an external destination is configured and verified, GitHub artifacts are only a rolling 90-day recovery copy.

## Live readiness check

The backend exposes two unauthenticated, read-only health endpoints:

- `/health` confirms the Node process responds. It does not verify the database.
- `/ready` runs a small database query and returns HTTP 200 only when the database is reachable; otherwise it returns HTTP 503 without exposing connection details.

To have Render route traffic only to a database-ready backend, open **schoolms-backend-prototype → Settings → Health Checks**, choose **Edit**, set the path to `/ready`, and save. Render uses HTTP health checks to decide whether an instance is ready for traffic and can restart an unhealthy running instance; verify the service becomes healthy after saving. See [Render health checks](https://render.com/docs/health-checks).

## Recover from a recent data mistake with Neon

Neon's Free plan currently advertises a six-hour Instant Restore window, subject to its current plan limits and the project's actual settings. Verify the window in the Neon console before relying on it. See [Neon's current Free plan information](https://neon.com/blog/neon-free-plan-1-gb-per-project).

1. Pause writes to SchoolMS if possible and record when the problem began.
2. In Neon, open the production branch's **Restore** screen. Use time-travel assistance to inspect the database immediately before the unwanted change.
3. Confirm the selected timestamp and the effect on writes made since then. A point-in-time restore rewinds the branch and can remove later changes.
4. Only after confirming the recovery point, perform the restore. Check the resulting branch and database health before resuming use.

Neon describes point-in-time restore in its [restore guide](https://neon.com/blog/announcing-point-in-time-restore). For a dropped table or a small set of records, first recover to an isolated branch and copy only the needed data where possible; a full rewind may discard valid later work.

## Run a supervised artifact restore drill

After the backup workflow creates an encrypted artifact, run the separate **Database Restore Drill** workflow to test recovery from the stored artifact itself:

1. Open **Actions → Database Backup and Restore Check** and open the successful run that created the artifact. Copy the numeric workflow run ID from the run page URL.
2. Open **Actions → Database Restore Drill → Run workflow**. Select the `main` branch and enter that backup run ID.
3. Run the drill and wait for the job to finish. It downloads the artifact from the selected run, decrypts it with `SCHOOLMS_BACKUP_ENCRYPTION_KEY`, reads the PostgreSQL major version from the archive, and restores it into a temporary database on the GitHub runner.
4. Confirm the run succeeds and its summary reports restored public tables. The temporary database is removed when the job ends. The drill does not connect to or change the live database.

The selected artifact must still be within its retention period, and the current encryption key must match the key used to create it. Keep the key in the approved password vault and do not put it in workflow inputs, logs, screenshots, or chat. Record the backup run ID, restore drill run ID, date, and result in the school's recovery record.

## Restore an encrypted GitHub artifact

Use this for recovery beyond the provider's restore window or if the provider account is unavailable. Download the encrypted artifact from the successful **Database Backup and Restore Check** workflow run. Decrypt it using the key held in the password vault, then restore it into a new, isolated PostgreSQL database of the same major version. The workflow's temporary restore check demonstrates that the dump imports into an isolated database; it also decrypts the encrypted copy and compares it byte-for-byte with the tested dump.

Do not restore an artifact directly over the live database as a first step. Validate the recovered records and schema in isolation, preserve the current database state, and plan any production cutover with the school's system owner.

## Recovery checklist

- Confirm a recent successful workflow run and encrypted artifact are available.
- Confirm the encryption key can be retrieved by an authorized backup custodian.
- Keep real student data out of screenshots, pull requests, and workflow logs.
- Before real-school use, perform and record a supervised restore drill and agree who can authorize a production recovery.
