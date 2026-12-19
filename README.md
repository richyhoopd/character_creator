# Table Companion

Phone-first companion for playing Shadowdark: React + Fastify + Socket.IO + PostgreSQL. Design: `docs/superpowers/specs/2026-12-19-table-companion-design.md`.

## Requirements

- Node 22+ (developed on 26) and npm
- Docker (Postgres runs as container `characters-db`, host port 5434)
- Ports free: 5434 (Postgres), 3000 (app), 5173 (Vite, dev only)

## From clone to playing

```sh
git clone <repo-url> characters && cd characters
git checkout table-companion
npm install
cp .env.example .env        # optional: the defaults are the same values
npm run db:up               # starts Postgres, waits until healthy; creates `characters` and `characters_test`
npm run play                # builds, migrates, serves web + API on port 3000
```

`npm run play` prints every address the app is reachable at. Open the `http://<LAN address>:3000` one on each phone (same Wi-Fi, plain http).

Content import (`npm run content:fetch`, `npm run content:import`) is declared but its scripts arrive in a later task.

## Scripts

| Script | Does |
|---|---|
| `npm run db:up` | `docker compose up -d --wait` |
| `npm run db:migrate` | Applies `server/db/migrations` to `DATABASE_URL` |
| `npm run db:generate` | Writes a new migration after editing `server/db/schema.ts` |
| `npm run dev` | API on 3000 (watch) + Vite on 5173, proxying `/api` and `/socket.io` |
| `npm run build` | Builds the web app to `dist/web` |
| `npm run play` | build + migrate + serve web and API on port 3000 |
| `npm test` | Vitest: server and shared (node), web (jsdom). Uses `characters_test` only |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run content:fetch` / `content:import` | Fetch and import rules content (Task 3) |

## Database

- `DATABASE_URL=postgres://characters:characters@localhost:5434/characters`
- `TEST_DATABASE_URL=postgres://characters:characters@localhost:5434/characters_test`
- Tests migrate `characters_test`, empty it before each server test file, and refuse to touch any other database.
- `characters_test` is created by `docker/initdb/01-create-test-db.sql`, which Postgres runs only when the volume is first created. On an older volume: `docker exec characters-db psql -U characters -d characters -c "CREATE DATABASE characters_test"`.
- Data lives in the named volume `characters_characters-pgdata`. Never run `docker compose down -v` unless you want it gone.
