# Rewards points prototype

A small web app for one shop. An administrator registers purchase transactions for members and sees the points each transaction earns.
Silver members earn 1 point per SEK and Gold members 1.5 points per SEK. A campaign gives Gold members double points from 2026-03-01 to 2026-03-31.
Everything runs locally: a Fastify REST API on SQLite and a React admin UI.

## Requirements

| Tool    | Version                            | Where it is pinned                                               |
| ------- | ---------------------------------- | ---------------------------------------------------------------- |
| Node.js | 26.x (built and tested on 26.14.0) | `.nvmrc` (`26`) and `engines` in `package.json` (`>=26.0.0 <27`) |
| pnpm    | 12.26.0                            | `packageManager` in `package.json`                               |

With nvm, `nvm use` picks up `.nvmrc`. On another Node major, `pnpm install` prints `[WARN] Unsupported engine ... wanted: {"node":">=26.0.0 <27"}` and carries on. Nothing else blocks it, but only Node 26 has been tested.

No other services, API keys or environment variables are needed. The SQLite driver (`better-sqlite3` 13) ships prebuilt binaries, so no compiler or `pnpm approve-builds` step is needed.

## Quick start

All commands run from the repository root through the workspace scripts in `package.json`.

```sh
pnpm install          # dependencies (a fresh clone also works with --frozen-lockfile)
pnpm seed             # create the SQLite database with the demo data
pnpm dev              # backend on port 3001, frontend on port 5173
```

| URL (with `pnpm dev`)               | What                                                    |
| ----------------------------------- | ------------------------------------------------------- |
| http://localhost:5173               | The app. `/api` and `/docs` are proxied to the backend. |
| http://localhost:5173/docs          | Swagger UI (also at http://127.0.0.1:3001/docs)         |
| http://127.0.0.1:3001/api/v1/health | API health check                                        |

The Vite dev server listens on `localhost` and the backend on `127.0.0.1`, so use the addresses as written.

Demo accounts (created by `pnpm seed`; the login screen has a "Fill in" button for each):

| Username | Password   | Role                        | Sees                                                                        |
| -------- | ---------- | --------------------------- | --------------------------------------------------------------------------- |
| `admin`  | `admin123` | Admin                       | everything, can register transactions and edit members, campaigns and tiers |
| `anna`   | `anna123`  | User (member M-001, Silver) | only her own transactions, the active campaigns for her tier, the rates     |
| `erik`   | `erik123`  | User (member M-002, Gold)   | the same, for M-002                                                         |

These passwords are **for the demo only**. They are public (in the seed source and on the login screen) and must be removed for any real use.

### Production-style run

```sh
pnpm build            # builds shared, backend and frontend
pnpm start            # NODE_ENV=production, one process on port 3001
```

`pnpm start` serves everything from http://127.0.0.1:3001: the app at `/`, the API at `/api/v1` and Swagger UI at `/docs`. Run `pnpm seed` first if there is no database yet.

### Tests and lint

```sh
pnpm test             # all test suites (shared, backend, frontend)
pnpm lint             # format check, lint and type check for every package and the root files
```

Lint, format, type check, build and test all run through Vite+ (the `vp` command), which `pnpm install` adds as a dev dependency (`vite-plus`). There is nothing extra to install: the `pnpm` scripts call the local `vp`. To run it by hand, use `pnpm exec vp check` (or `pnpm exec vp check --fix` to format) inside a package; `pnpm format` does that for the whole repository.

### Environment variables (all optional)

| Variable        | Default               | Used for                                                        |
| --------------- | --------------------- | --------------------------------------------------------------- |
| `PORT`          | `3001`                | backend port                                                    |
| `HOST`          | `127.0.0.1`           | backend address                                                 |
| `DB_PATH`       | `data/aitdemo.sqlite` | SQLite file; a relative path is resolved against `apps/backend` |
| `COOKIE_SECURE` | `false`               | set `true` behind https to add `Secure` to the session cookie   |
| `LOG_LEVEL`     | `info`                | server log level                                                |

## Sample data and the database

`pnpm seed` builds the database from scratch:

1. Deletes the database file (`apps/backend/data/aitdemo.sqlite`, or `DB_PATH`) and its `-wal`/`-shm` files, then recreates and migrates it. Running it again always gives the same clean state. Stop a running server first, because the file is replaced under it. With `NODE_ENV=production` it refuses unless `--force` is passed.
2. Inserts the tiers (Silver 1 point per SEK, Gold 1.5), the members `M-001` Anna Svensson (Silver) and `M-002` Erik Lindqvist (Gold), and the campaign `C-001` (Gold, 2x, 2026-03-01 to 2026-03-31).
3. Registers the transactions `TX-001` to `TX-005` (these are the transaction IDs the caller sends) through the same service the API uses, so the points are calculated by the real rules and not typed in.
4. Creates the three demo users, checks the dashboard totals against the raw transactions ("KPI aggregates consistent") and prints both tables.

Expected result, as printed by `pnpm seed`:

| Tx     | Date       | Member | Level  | Amount    | Points               |
| ------ | ---------- | ------ | ------ | --------- | -------------------- |
| TX-001 | 2026-02-15 | M-001  | Silver | 100 SEK   | 100                  |
| TX-002 | 2026-02-15 | M-002  | Gold   | 100 SEK   | 150                  |
| TX-003 | 2026-02-15 | M-002  | Gold   | 99 SEK    | 148                  |
| TX-004 | 2026-03-10 | M-002  | Gold   | 99.99 SEK | 299 (campaign C-001) |
| TX-005 | 2026-03-10 | M-001  | Silver | 100 SEK   | 100                  |

The schema is created by in-code migrations that also run when the server starts. Data persists across restarts.

## Order of work and the first verified flow

1. **Points calculation as a pure function**, in the shared package, before any database or UI. It was verified first: unit tests for every row of the expected table, the campaign boundary dates (2026-02-28 no, 2026-03-01 yes, 2026-03-31 yes, 2026-04-01 no), floor-once rounding, amount parsing and date validation.
2. **Database and `POST /transactions`**: migrations, the seed command, validation with field errors, idempotent registration on the transaction ID (a repeat returns the first transaction, a reused ID with different details is a 409, including two concurrent identical requests) and the stored snapshot. The seed reproducing the expected table through the real service was the first end-to-end check.
3. **UI form**: the register form with a live points preview, the transactions table and the already-registered and reused-ID messages. Its first pass was built in parallel with step 2 against the shared API schemas, with the API mocked in tests, and then run against the real backend.

Added later at the owner's request, after the first pass:

- IDs stored as plain integers, with `M-001` formatting only at the edge, and the caller's own transaction ID as the idempotency key
- Immutable transactions (database triggers, 405 in the API, no edit controls)
- Campaigns must name their tiers explicitly
- Login with Admin and User roles
- Dashboard backed by aggregate tables
- A date picker instead of the browser's date input
- Dark mode (Light, Dark, System)

## Key technical choices and assumptions

- **Fastify + Kysely + SQLite**: a small, typed, local stack with no server to install; Kysely keeps SQL explicit and typed and would also run on PostgreSQL.
- **`better-sqlite3` as the driver**: synchronous, mature, ships prebuilt binaries for Node 26 on Windows, macOS and Linux, and Kysely supports it directly.
- **TypeBox schemas in `@aitdemo/shared` are the single source of truth**: a schema is plain JSON Schema, so the backend validates with it, serialises responses with it and gets the OpenAPI document from it without a conversion step, and the frontend uses the same schemas (through one shared `validate` function) for its forms and to parse responses.
- **Dates are plain `YYYY-MM-DD` strings** everywhere, with no time zones; the campaign check is a string comparison with both ends inclusive. The dashboard labels months `YYYY-MM`. The only value with a time of day is the server's `createdAt` audit instant (ISO 8601, UTC), which the UI shows as a date.
- **IDs have no cap**: `M-001`, ... `M-1000`, ... (members, campaigns and users); the digits just get longer. The internal transaction key is never shown (SQLite's 64-bit integer). The Swagger UI shows a realistic example for every field.
- **Points are floored once**, after the earn rate and the multiplier are applied, never per step.
- **No stacking**: if several campaigns match, the one with the highest multiplier wins (lowest campaign ID on a tie). The brief does not say, so this is an assumption.
- **Snapshot per transaction**: each row stores the tier, earn rate, campaign and multiplier it was calculated with, so later changes to rates or campaigns never rewrite history. The member's current name is looked up for display only.
- **Amounts are money**: integer minor units in storage and a decimal string on the wire (see below).
- **IDs**, **immutability** and **login** are described in their own sections below.

## Numbers in the database

All money, rates and points are integers. Floating point numbers cannot store values like 0.1 or 99.99 exactly, so sums and products would drift by tiny amounts. Integers are exact.

| Column             | Meaning                              | Examples                                          |
| ------------------ | ------------------------------------ | ------------------------------------------------- |
| `amount_minor`     | Amount in öre (1/100 SEK)            | 99.99 SEK is `9999`, 100 SEK is `10000`           |
| `earn_rate_milli`  | Points per SEK, in thousandths       | Silver `1000` (1 point), Gold `1500` (1.5 points) |
| `multiplier_milli` | Campaign multiplier, in thousandths  | 2x is `2000`; no campaign is `1000`               |
| `points`           | The result, a whole number of points | `299`                                             |

The formula, computed with BigInt so it cannot overflow:

```
points = floor(amountMinor × earnRateMilli × multiplierMilli ÷ 100,000,000)
```

Worked example, Gold, 99.99 SEK on 2026-03-10 (campaign applies): 9999 × 1500 × 2000 ÷ 100,000,000 = 299.97, floored to **299**. Rounding at each step would give a different answer: 99.99 × 1.5 = 149.985, floored to 149, times 2 = **298**. Rounding once at the end is exact and does not depend on the order of the steps.

The `transactions` row also stores `earn_rate_milli`, `multiplier_milli`, `tier_code` and `campaign_id` as a snapshot of what the points were calculated with.

People never type these integers. The UI and the API accept decimals (an amount of `99.99`, an earn rate of `1.5`, a multiplier of `2`) and convert them with string parsing, never `parseFloat`.

## IDs

- The database stores plain integers (`members.id = 1`). The `M-001`, `C-001`, `U-001` form exists only at the API and UI edge: it is formatted when a row leaves the backend and parsed back to an integer when a request comes in. `M-007` and `M-0007` are the same ID.
- Members, campaigns and users get their number from SQLite `AUTOINCREMENT`, which never reuses a number, even after a delete.
- A transaction has **two identifiers**. `transactions.id` is an `AUTOINCREMENT` 64-bit integer, used for joins and ordering and never shown in the API. `transactions.transaction_id` is the ID the caller sends (the shop's receipt number, or what the admin types) and is `UNIQUE`: it is the transaction's public `id` in the API and the idempotency key. IDs are matched exactly: `TX-007`, `tx-007` and `TX-0007` are three different IDs.

Details and limits are in SPEC section 5.

## Idempotent registration

Registering the same transaction ID twice never awards points twice. The caller's transaction ID is the idempotency key, so a till that retries after a timeout, a double click, or two requests at the same moment all end with exactly one row:

| Request                                   | Result                                                                                                               |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| New transaction ID                        | `201` and the transaction                                                                                            |
| Same ID, same member, date and amount     | `200`, header `Idempotent-Replayed: true`, the **first** transaction (with its original points). Nothing is written. |
| Same ID, different member, date or amount | `409 TRANSACTION_ID_REUSED`. Nothing is written.                                                                     |

Points, tier and campaign are not compared: the first answer stays the answer. On a timeout, retry with the **same** ID; a new ID per attempt would be a new purchase. A correction is a new transaction with a new ID, never a resend of the old one.

```sh
# the first call: 201 Created
curl -b jar.txt -H "Content-Type: application/json" -H "X-Requested-With: aitdemo"   -d '{"id":"POS-17-88231","transactionDate":"2026-03-10","memberId":"M-002","amount":"99.99"}'   -i http://127.0.0.1:3001/api/v1/transactions
# the same call again: 200 OK, Idempotent-Replayed: true, the same body (299 points, not 598)
# the same ID with "amount":"150": 409 TRANSACTION_ID_REUSED
```

In PowerShell use `curl.exe` and write the JSON body to a file (`-d "@body.json"`). How it works, with the status table, is in SPEC section 22.

## Immutable transactions

A registered transaction cannot be edited or deleted through the application or by an ordinary SQL statement:

- **Database**: triggers abort any `UPDATE` or `DELETE` on `transactions`.
- **API**: `PUT`, `PATCH` and `DELETE` on `/api/v1/transactions` and `/api/v1/transactions/:id` answer `405 IMMUTABLE_TRANSACTION` with `Allow: GET`.
- **UI**: there are no edit or delete controls, and the register page says so.

The triggers are a safety catch, not a lock: someone with schema access (`DROP TRIGGER`) can still fix bad data. See SPEC section 15.

To correct an amount, register a new transaction with its own ID. The original stays as it was. There is no credit, reversal or negative amount in this prototype, so a correction can only add points. A ledger with credit entries is the natural next step (see "If usage grows").

Members, campaigns and tier rates can still be changed; old transactions keep their snapshot. More in SPEC section 15.

## Login and roles

The brief had no login. It was added at the owner's request, as an extension, to show the different views.

| Role            | What it sees and does                                                                                                                                           |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Admin           | Dashboard for the whole shop, transactions (register, list, filter), members, campaigns and tiers (all editable)                                                |
| User (a member) | A dashboard with their own numbers, their own transactions read-only with a points total, the active campaigns for their tier, and the rates. Nothing editable. |

Access is enforced in the backend (route guards plus scoping in the services), not only in the UI: a User gets 403 for admin routes and cannot read another member's data. Sessions are random IDs in an HTTP-only, `SameSite=Lax` cookie stored in the `sessions` table (8 hours). Every `POST`, `PUT`, `PATCH` and `DELETE` must carry the header `X-Requested-With: aitdemo` as CSRF protection; the frontend always sends it. Passwords are hashed with scrypt before they are stored. The login request carries the password as typed, so it is protected by https, not by the application: local development uses plain http, and any real deployment needs TLS and `COOKIE_SECURE=true`.

The accounts are demo accounts only (see Quick start). Roles and the authorization matrix are in SPEC section 12.

## API

- Swagger UI: `/docs` (http://localhost:5173/docs in dev, http://127.0.0.1:3001/docs with `pnpm start`), the raw OpenAPI document at `/docs/json`. Base path `/api/v1`.
- Every error has the same shape, with `fieldErrors` keyed by request field for validation errors:
  `{ "error": { "code": "VALIDATION_ERROR", "message": "Validation failed", "fieldErrors": { "amount": ["Amount must be a string"] } } }`
- The amount is sent as a **string** (`"amount": "99.99"`), so it is never rounded as a float on the way. A JSON number is a 400 on `amount`. Responses return `amountMinor` (an integer in öre).

Example, after `pnpm seed` and `pnpm start` (Git Bash, macOS or Linux shell; in Windows PowerShell use `curl.exe` and escape the inner quotes):

```sh
curl -c jar.txt -H "Content-Type: application/json" -H "X-Requested-With: aitdemo" \
  -d '{"username":"admin","password":"admin123"}' http://127.0.0.1:3001/api/v1/auth/login
curl -b jar.txt -H "Content-Type: application/json" -H "X-Requested-With: aitdemo" \
  -d '{"id":"TX-006","transactionDate":"2026-03-31","memberId":"M-002","amount":"99.99"}' \
  http://127.0.0.1:3001/api/v1/transactions
```

## Testing

### Automated (`pnpm test`)

Results of the last run (1,180 tests, all passing):

| Package             | Tests           | Coverage (statements / branches / functions / lines)                                         |
| ------------------- | --------------- | -------------------------------------------------------------------------------------------- |
| `@aitdemo/shared`   | 436 in 10 files | 100 / 100 / 100 / 100 (`pnpm test` fails below 100)                                          |
| `@aitdemo/backend`  | 410 in 21 files | 99.0 / 95.7 / 99.4 / 99.1 (thresholds 90 / 85 / 90 / 90)                                     |
| `@aitdemo/frontend` | 334 in 24 files | not measured by `pnpm test`; one manual run with `--coverage` gave 90.6 / 81.1 / 93.4 / 92.8 |

- **Shared (unit)**: points for every expected row, campaign boundary dates, floor once, overlapping campaigns, large amounts without precision loss, amount parsing (`"1,5"`, `"1e3"`, `" 1"` and others rejected), real calendar dates (leap days), ID formatting and parsing, every schema.
- **Backend (integration, Fastify `inject` on SQLite with the real migrations)**: the seed gives exactly the expected table; validation of every field with the right `fieldErrors` key; idempotent registration (replay, reused ID, concurrent identical requests, replay after a tier change); a schema guard that no ID column holds a prefix; immutability at the database and API layers; login, logout, session expiry, a table-driven 401 test over every protected route, 403 for Users on admin routes and member scoping; dashboard numbers against a fixed oracle; the KPI aggregate tables equal a `GROUP BY` over transactions after 200 random registrations, and `EXPLAIN QUERY PLAN` proves the dashboard never scans `transactions`; persistence on a file database; the OpenAPI document; serving the built frontend.
- **Frontend (Vitest, Testing Library, jsdom, API mocked with MSW)**: the register form (empty ID field, validation, success, already-registered message, reused-ID message, preview), the sortable table, the member search box, the date picker (also with far-off time zones), campaign and tier dialogs, login and role redirects, the role-filtered sidebar, read-only member pages, the dashboard, the theme toggle, and that no edit or delete controls exist.

### What remains

- No end-to-end browser test suite (for example Playwright). The UI is tested in jsdom with a mocked API, plus the manual checks above.
- Frontend coverage is not enforced. The test output also shows harmless chart size warnings from jsdom.
- Erik's browser session was not checked manually (only through the API and the automated tests). No manual screen reader or cross-browser testing.
- Login has no rate limiting or lockout, no password change or reset, and no audit log.
- `GET /transactions` returns every matching row; there is no pagination.
- One SQLite file with one writer, in one server process. Running `pnpm seed` while the server is up replaces the file under it.
- No credits or reversals: a correction can only add points.
- The PostgreSQL designs in the docs are not implemented or tested. Only Node 26 has been tested.

## If usage grows

The prototype runs locally on SQLite, which is right for its size. Two design documents cover growth; none of it is built:

- **PostgreSQL** with a connection pool, identity columns for IDs and `INSERT ... ON CONFLICT (transaction_id)` as the idempotency check.
- **Pagination, filters and indexes** for transaction lists, and partitioning by time for very large tables.
- **Rollups for reporting**: the dashboard already reads pre-computed aggregate tables, so its cost does not grow with the number of transactions. At high write rates these can move to an asynchronous worker.
- A **points ledger** with credit and reversal entries linked to the original transaction. (Idempotent registration is already built: see above.)
- **Several stores and tenants** with strict tenant isolation (`tenant_id` on every row, row-level security).

## Project layout

```
.
├─ apps/
│  ├─ backend/     Fastify API, Kysely, SQLite, seed command (src/, tests/)
│  └─ frontend/    React UI with shadcn/ui, TanStack Query, react-hook-form (src/)
├─ packages/
│  └─ shared/      TypeBox schemas, types, points, money, date and ID logic (src/, tests/)
├─ docs/SPEC.md    the specification
├─ assets/brand/   logo
├─ package.json    root scripts, engines, packageManager
└─ pnpm-workspace.yaml
```
