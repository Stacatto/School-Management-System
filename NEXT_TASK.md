# Next Task — AADS Handover Smoke Test

## Primary task
**Run a documentation-only cross-agent handover smoke test without changing application behavior.**

- **Priority:** P1
- **Status:** Ready
- **Why:** Confirm that another AI platform can understand the current SchoolMS state from GitHub records and continue without relying on this conversation.

## Context
AADS project instructions and state records have been introduced into the existing repository. The current application is an explicitly documented prototype. Preserve the existing frontend, backend, mobile, infrastructure and operational workflows.

## Scope
### In scope
- Create a short-lived docs-only branch.
- Have a second AI tool read `AGENTS.md`, `PROJECT_STATUS.md`, `NEXT_TASK.md`, `HANDOVER.md` and relevant README/architecture docs.
- Ask it to summarize project state and propose one small documentation-only change.
- Review its diff and handover, then close the test PR.

### Out of scope
- Application code changes.
- Database schema or data changes.
- Deployment, credentials, secrets or live service changes.
- Claims of production readiness.

## Acceptance criteria
- [ ] Incoming AI correctly identifies prototype-only status and synthetic-data restriction.
- [ ] Incoming AI identifies the actual stack and current CI job names.
- [ ] Incoming AI distinguishes verified repository facts from unverified deployment/backup state.
- [ ] Incoming AI makes no application code or infrastructure changes.
- [ ] Handover records exact branch and commit information.
- [ ] Human owner reviews the test PR before merge.

## Verification
No application test is required for a docs-only smoke test. Confirm the PR diff contains documentation only and inspect the relevant GitHub Actions result if triggered.

## Completion
Update `PROJECT_STATUS.md`, `CHANGELOG.md` and `HANDOVER.md` with the actual result. Do not mark this task complete until the incoming-agent test has occurred.
