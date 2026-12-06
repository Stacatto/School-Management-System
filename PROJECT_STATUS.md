# SchoolMS Project Status

> Snapshot derived from the repository documentation, structure and workflows on 2026-12-06. Update when project state changes.

## Snapshot
- **Project:** SchoolMS — School Management System
- **Repository:** `Stacatto/School-Management-System`
- **Default branch:** `main`
- **Status:** Prototype / active development
- **Last inspected:** 2026-12-06
- **Latest inspected main commit:** `e7e91995274118c34389e89dc6615728ab18f464`
- **Latest inspected commit message:** Merge PR #67 — Add secure assignment submission attachments

## Product purpose and declared limits
The README describes a full-stack prototype exploring workflows for Admin, Teacher, Student and Parent roles, including attendance, grades, fees, assignments, timetable, transport and messaging.

**Critical limitation:** The README explicitly states this is not validated for production or real school records. Use synthetic data only. No independent production security, privacy, load or compliance review is established by the inspected documentation.

## Technology and components
| Area | Repository-declared technology |
|---|---|
| Frontend | Next.js 14 App Router, React, TypeScript, Tailwind CSS |
| Backend | Node.js 20, Express, TypeScript |
| ORM / database | Prisma 5 / PostgreSQL 16 |
| Cache | Redis 7 |
| Realtime | Socket.IO |
| Mobile | Expo / React Native |
| Notifications | Separate notifications service |
| Infrastructure | Docker Compose, Nginx, Kubernetes/Kustomize |
| Monitoring | Prometheus, Grafana, ELK, Sentry |
| Hosting / release | README and release runbook describe Render deployments |

## Repository areas inspected
- `backend/`: API, Prisma schema, modules, middleware and unit/integration tests.
- `frontend/`: Next.js application, role-specific pages, components and E2E tests.
- `mobile/`: Expo application.
- `services/notifications/`: notification microservice.
- `k8s/`, `nginx/`, `monitoring/`: deployment and operations configuration.
- `.github/workflows/`: CI/CD, encrypted database backup/restore check, and restore drill.
- `.claude/`: existing Claude-specific settings; preserve unless a scoped task requires a change.

## Existing automation observed
- `.github/workflows/ci-cd.yml` runs Backend Tests and Frontend Build on pull requests to `main`; Docker and Kubernetes deployment jobs are currently disabled with `if: false`.
- `.github/workflows/database-backup.yml` schedules a weekly encrypted backup and isolated restore check; it requires the documented Actions secrets.
- `.github/workflows/database-restore-drill.yml` runs a manual restore drill from a selected backup artifact.
- Existing operational runbooks cover release/rollback, database recovery, MFA recovery and assignment submission files.

## Verified versus unverified
**Verified by repository inspection:** the above files, folders, declared stack, CI job names and documentation statements exist on `main).

**Not established by this inspection:** current live deployment health, whether backup secrets are configured, whether the latest CI runs pass, whether the database restore drill has succeeded recently, production readiness, or real-world security/compliance.

## Current AADS integration
- [x] Added project-specific AI contributor instructions.
- [x] Added this project status snapshot.
- [x] Added handover and next-task records.
- [ ] Complete a docs-only cross-agent handover smoke test.
- [ ] Review GitHub ruleset/branch protection for this public repository and confirm enforcement.
- [ ] Confirm current CI status on a test pull request.

## Current risks / constraints
1. Do not use real school records; prototype status is explicit in README.
2. Authentication, RBAC, student data, uploads, fees/payments and migrations need careful server-side review.
3. Public repository visibility is confirmed by GitHub metadata at inspection time. Review whether this visibility is intentional before adding sensitive project material.
4. Backup workflows depend on correctly configured secrets and a separately protected encryption key.
