# SchoolMS release and rollback checklist

This guide describes the current GitHub-to-Render release path for the SchoolMS prototype. It is a release checklist, not a production certification. Continue using synthetic records only.

## Before merging a change

1. Open a pull request targeting `main` and state the affected workflow or data area.
2. Wait for the GitHub Actions **Backend Tests** and **Frontend Build** checks to pass. Do not merge with either check failed or still running.
3. For schema or data migrations, confirm a recent successful encrypted backup exists and review the [database recovery runbook](database-backup-restore.md). Prefer backward-compatible changes so old application code can still run against the updated schema.
4. Ask a second maintainer to review access-control, authentication, and personal-data changes.
5. Before a real-school pilot, configure GitHub branch protection to require pull requests and the two checks above on `main`. The current CI workflow's Docker and Kubernetes jobs are disabled.

## Deploying through Render

Render deploys services from their linked Git branch when auto-deploy is enabled. The current demo uses `main`; verify the backend and frontend services still point to the intended repository and branch.

After merging:

1. In Render, open **schoolms-backend-prototype → Deploys** and **schoolms-frontend-prototype → Deploys**.
2. Confirm each service has deployed the commit from the merge and shows **Live**.
3. Open `https://schoolms-backend-prototype.onrender.com/ready`. A healthy response is HTTP 200 with `"status":"ready"` and `"database":"ok"`.
4. Open the frontend URL and confirm the sign-in page loads. Log in with the deployment's configured administrator account and check only the changed workflow using synthetic data.
5. Review recent Render logs for startup errors. A successful GitHub build does not replace these live checks.

Render performs HTTP health checks using the path configured in the service settings. The backend readiness endpoint checks PostgreSQL, unlike `/health`, which only confirms the server process responds. See [Render health checks](https://render.com/docs/health-checks) and [Render deploys](https://render.com/docs/deploys).

## Rolling back a bad application deploy

1. Stop further merges to `main` while assessing the issue.
2. In the affected Render service, open **Deploys**, find the last known-good deploy, and choose **Rollback**.
3. Confirm the service becomes **Live**, then check `/ready` and the changed workflow again.
4. Dashboard rollbacks disable auto-deploy for that service. Re-enable it only after the fix is merged and you are ready for new commits to deploy.

A code rollback does not undo database writes or schema changes. If a release changed the database, assess compatibility before rolling application code back. For data loss, preserve current state and follow the recovery runbook; do not use a code rollback as a database restore.

See [Render's rollback guide](https://render.com/docs/rollbacks).

## Release record

For each meaningful release, record:

- merged pull request and commit;
- backend and frontend Render deploy status;
- readiness check result;
- synthetic workflow reviewed;
- backup artifact available when the change affects data or schema;
- rollback deploy selected if one was needed.
