# SchoolMS Architecture Snapshot

This document summarizes the architecture declared in the repository README and corroborated by the visible project structure. It is not an independent architecture audit.

## Request and service topology

```text
Browser
  -> Nginx
      -> Next.js frontend (port 3000)
      -> Express API (port 5000)
      -> Socket.IO realtime channel

Express API
  -> PostgreSQL (Prisma)
  -> Redis
  -> Notifications service (port 5010)
  -> Prometheus metrics / Sentry
  -> Elasticsearch logging

Mobile client
  -> API and push notification endpoints
```

## Main technology
- Frontend: Next.js 14 App Router, React, TypeScript, Tailwind CSS.
- Backend: Node.js 20, Express, TypeScript.
- ORM/database: Prisma 5 and PostgreSQL.
- Cache/session blacklist: Redis.
- Realtime: Socket.IO.
- Mobile: Expo/React Native.
- Notifications: separate service under `services/notifications/`.
- Infrastructure: Docker Compose, Nginx, Kubernetes/Kustomize.
- Monitoring: Prometheus, Grafana, ELK and Sentry.

## Repository map
| Path | Responsibility |
|---|---|
| `backend/src/modules/` | Domain API modules |
| `backend/src/middleware/` | Authentication, RBAC, validation, audit and error handling |
| `backend/prisma/` | Prisma schema and database setup |
| `backend/src/__tests__/` | Backend unit and integration tests |
| `frontend/src/app/` | Next.js routes and role-specific screens |
| `frontend/e2e/` | Playwright end-to-end tests |
| `mobile/` | Expo application |
| `services/notifications/` | Notifications microservice |
| `docs/operations/` | Operational runbooks |
| `.github/workflows/` | CI/CD and database recovery automation |
| `k8s/`, `nginx/`, `monitoring/` | Infrastructure and observability configuration |

## CI and deployment notes
The existing CI workflow defines Backend Tests and Frontend Build checks for PRs to `main`. Docker image publishing and Kubernetes deployment jobs are currently disabled in that workflow. The release runbook separately describes Render deployments. Verify current deployment configuration in the provider console; repository docs alone do not prove a service is live.

## Security boundaries requiring careful review
- Role-based access and object ownership must be enforced server-side.
- Student, parent, teacher and fee data are sensitive.
- Uploaded assignment files require validation and requester authorization for download.
- Secrets belong in provider/GitHub secret stores, never in source control.
- Database changes require migrations, backup planning and recovery review.

## Open questions
- Confirm current production-like deployment topology and whether it remains Render as described in the runbook.
- Confirm the actual configured backup secrets and latest restore-drill evidence.
- Confirm whether public repository visibility is intentional.
- Confirm which mobile workflows are currently supported end-to-end.
