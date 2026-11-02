# activityos.ai — Provider Dashboard v0.1

A local development application for a fictional dance school. It includes a Next.js provider dashboard, a NestJS REST API, and PostgreSQL accessed through Prisma. Authentication is not implemented; do not expose this development app to the public internet or use real student information.

## Prerequisites

- Node.js 26 LTS (Node.js 20.9 or later is required by Next.js)
- pnpm 12
- Docker Desktop with Docker Compose

On this Mac, Docker Desktop’s CLI is installed inside the app but is not currently on `PATH`. In a terminal where `docker` reports “command not found,” run:

```sh
export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"
```

## Start locally

1. Copy the environment examples:

   ```sh
   cp .env.example .env
   cp apps/api/.env.example apps/api/.env
   cp apps/web/.env.example apps/web/.env.local
   ```

2. Start PostgreSQL: `docker compose up -d postgres`.
3. Install dependencies: `pnpm install`.
4. Apply the initial migration and generate Prisma Client: `pnpm db:migrate`.
5. Seed the fictional demo organization: `pnpm db:seed`.
6. Start the dashboard and API: `pnpm dev`.
7. Open [http://localhost:3000](http://localhost:3000). The API runs at [http://localhost:4000/api/v1](http://localhost:4000/api/v1).

The API is the only application component that connects to PostgreSQL. For this local-only milestone it scopes requests to the seeded organization selected by `DEMO_ORGANIZATION_SLUG` (default: `demo-dance-academy`). The browser never supplies organization ownership IDs.

## Useful commands

- `pnpm dev` — run web and API in development mode.
- `pnpm build` — build all workspace applications.
- `pnpm lint` — lint all workspace applications.
- `pnpm test` — run unit tests.
- `pnpm test:integration` — run API integration tests (requires Docker and a migrated, seeded database).
- `pnpm db:studio` — open Prisma Studio.
- `pnpm db:reset` — reset the local database and re-seed it (destructive to local database contents).

## Local-only security note

This milestone intentionally has no authentication. It is for local development with synthetic data only. Do not deploy it or place real student information in it until authentication, authorization, privacy, and security controls are implemented and reviewed.
