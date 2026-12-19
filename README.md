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
npm run db:migrate          # makes the tables
npm run content:fetch       # downloads the rules content to `vendor/`
npm run content:import      # puts it in the database
npm run play                # builds, migrates, serves web + API on port 3000
```

`npm run play` prints every address the app is reachable at. Open the `http://<LAN address>:3000` one on each phone (same Wi-Fi, plain http). The firewall and the rest: [On the phones](#on-the-phones).

The rules content is not in the repo. Fetch and import it once: `npm run content:fetch && npm run content:import`.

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
| `npm run test:e2e` | Builds the web app and runs the browser tests |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run content:fetch` / `content:import` | Fetch the rules content to `vendor/` and import it |
| `npm run content:export-hosted` | Writes `hosted-content.json`: the content without the texts of the books |
| `npm start` | What a server runs: migrate, load `hosted-content.json`, serve. Needs `DATABASE_URL` and a build |

## Put it online

The hosted copy has names, numbers, dice, effects, choices and pictures, but none of the texts of the books: where a text was the only rule it says "See your book for this one." What players and the host make stays in each database: nothing of it is in the export.

On Railway, with a project that has a Postgres service and an empty service for the app:

```sh
npm run content:export-hosted              # from vendor/, again after every change to the import
railway up --no-gitignore --service <app>  # the content file is git-ignored, so .railwayignore decides what is sent
```

| Variable | Value |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}`, required |
| `PORT` | Railway sets it |
| `BEHIND_PROXY` | `1`, set in the `Dockerfile`. Believes the proxy about the address and https. Never set it where phones connect directly |
| `HOST` | Optional, `0.0.0.0` |

- Health check path: `/api/health`. One instance only: live tables and the limits on wrong PINs and codes are kept in memory.
- Every start migrates, loads the content again and serves. It refuses a database that has the full texts.
- `.railwayignore` lists what may be sent; everything else stays here. To see the list: `rg --files --hidden --no-ignore --ignore-file .railwayignore`.

## Database

- `DATABASE_URL=postgres://characters:characters@localhost:5434/characters`
- `TEST_DATABASE_URL=postgres://characters:characters@localhost:5434/characters_test`
- Tests migrate `characters_test`, empty it before each server test file, and refuse to touch any other database.
- `characters_test` is created by `docker/initdb/01-create-test-db.sql`, which Postgres runs only when the volume is first created. On an older volume: `docker exec characters-db psql -U characters -d characters -c "CREATE DATABASE characters_test"`.
- Data lives in the named volume `characters_characters-pgdata`. Never run `docker compose down -v` unless you want it gone.

## On the phones

1. Connect the computer and the phones to the same Wi-Fi.
2. If the macOS firewall is on, it may ask whether to allow or deny the connection: allow it. To change that later: System Settings, Network, Firewall, Options ([Apple's guide](https://support.apple.com/guide/mac-help/block-connections-to-your-mac-with-a-firewall-mh34041/mac)).
3. On each phone open the `http://<LAN address>:3000` address that `npm run play` printed. `localhost` works only on the computer itself.
4. Everybody makes an account and a hero. One person opens a table, and the others join with its four-letter code. People without a phone are added by name.

The computer has to stay awake while you play. If a phone cannot connect, check the firewall first, then whether the Wi-Fi keeps devices apart, as guest networks often do.

Not confirmed yet: these steps with a real phone, and the firewall's question for this app.

## Tests

```sh
npm run typecheck
npm test
npx playwright install chromium   # once, the browser for the next line
npm run test:e2e
```

- Both kinds need Postgres (`npm run db:up`) and the rules content in `vendor/`. The browser tests also need a network connection and port 3100.
- Both empty `characters_test`, so run one after the other, never at the same time.
- `tests/e2e/table.spec.ts` plays a whole session with two phones and somebody without one. `solo.spec.ts` does it with one phone.

## Pictures

The pictures are in the repo, in `web/public/pictures`, so playing needs no download.

- **Icons** come from [game-icons.net](https://github.com/game-icons/icons), recoloured and without their background. Licence CC BY 3.0, some CC0 1.0.
- **Illustrations** are old public domain prints, toned to match. `scripts/pictures/art-sources.json` has the source of each.

The app names every maker under Picture credits, from `web/src/pictures/credits.json`. Keep it complete: CC BY asks for it. `npm run pictures:check` checks the pictures and their credits.
