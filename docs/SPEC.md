# Rewards prototype: build spec and contract

This file is the single source of truth for every agent working on the repo. Where the code and this file disagree, fix the code, or fix this file in the same change and say so.

## 1. Product

One shop. An administrator registers purchase transactions for members and sees the points each transaction earns.
Brief requirements (the "assignment"):

- Two seeded members: `M-001` Silver, `M-002` Gold.
- Silver earns 1 point per SEK, Gold 1.5 points per SEK.
- One seeded campaign: Gold earns 2x points from 2026-03-01 to 2026-03-31 inclusive (3 pts/SEK). Silver is unaffected.
- Points are floored once per transaction, after the multiplier.
- The admin picks a member and enters a transaction ID, a transaction date (date only, no time) and an amount in SEK (positive, at most 2 decimals). The date decides whether the campaign applies.
- The transaction ID is required, is chosen by the caller (the shop or the admin) and is unique across the app. It is also the idempotency key: sending the same ID again must not create a second transaction or award points twice (section 22). The same ID with different details is refused, and the UI shows a clear message.
- Persist to SQLite. A list shows: transaction ID, date, member ID, member level, amount, points.
- Expected seed result:

| Tx     | Date       | Member | Level  | Amount     | Points |
| ------ | ---------- | ------ | ------ | ---------- | ------ |
| TX-001 | 2026-02-15 | M-001  | Silver | SEK 100    | 100    |
| TX-002 | 2026-02-15 | M-002  | Gold   | SEK 100    | 150    |
| TX-003 | 2026-02-15 | M-002  | Gold   | SEK 99     | 148    |
| TX-004 | 2026-03-10 | M-002  | Gold   | SEK 99.99  | 299    |
| TX-005 | 2026-03-10 | M-001  | Silver | SEK 100    | 100    |

Out of scope: multiple shops or currencies, time zones, returns or reversals, cloud deployment. (Login was out of scope in the brief. The owner added it later, see section 12.)

Extensions the owner asked for on top of the assignment:

- Tiers, members and campaigns live in SQLite and are fully configurable (REST API and admin UI), because the points conversion and campaign durations vary.
- Sequential IDs for members, campaigns and users (`M-001`, `C-001`, `U-001`). Transactions use the caller's own ID as an idempotency key (section 22), with an internal integer primary key.
- Swagger UI for the REST API.
- A `seed` command that rebuilds the demo database after `git clone`.
- A design token system in CSS.
- A full test suite.

## 2. Toolchain and repo layout

- **Vite+** (VoidZero, the `vp` CLI, installed locally as v1.3.0). Use it for dev, build, test, lint, format and type check. Discover the exact commands and config shape from `vp --help` and its docs. Do not guess.
- **Turborepo** (`turbo`, root devDependency, config in `turbo.json`) orchestrates and caches the per-package tasks across the workspace (`build`, `lint`, `test`, `dev`). Each package script still calls Vite+ (`vp pack` / `vp build`, `vp check`, `vp test`); turbo only decides order and caching. Do not use `vp run` for cross-package orchestration.
- **pnpm workspaces**. Node version: the repo pins it with `.nvmrc` and `engines` to the Node major that was used to build it (the dev machine runs Node 26.x). Verify that every native dependency installs on that version.
- TypeScript everywhere, strict.
- Lint rules: `any` is banned (`no-explicit-any` as error, including `as any`). Use precise interfaces and types throughout. Avoid `as` casts, and use `unknown` plus narrowing at boundaries. No `@ts-ignore`. `@ts-expect-error` needs a description.
- tsconfig: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `verbatimModuleSyntax`.

```
/
├─ package.json            root scripts (see §3), pnpm workspace, engines
├─ pnpm-workspace.yaml
├─ vite.config.ts          vp lint/fmt config (shape per Vite+ docs)
├─ turbo.json              Turborepo task graph and cache settings
├─ tsconfig.base.json
├─ .nvmrc  .gitignore  .editorconfig
├─ README.md               (written last, see §10)
├─ docs/SPEC.md
├─ packages/shared/        @aitdemo/shared  types, TypeBox schemas, pure domain logic
├─ apps/backend/           @aitdemo/backend  Fastify + Kysely + SQLite
└─ apps/frontend/          @aitdemo/frontend React + shadcn/ui
```

## 3. Root scripts (names are part of the contract)

`build`, `test`, `lint` and `dev` run through `turbo run <task>`, which runs the package script of the same name in every workspace package that has one (cached, in dependency order). `seed` and `start` are plain `pnpm --filter @aitdemo/backend run <script>`. Every package therefore provides `build`, `test` and `lint` scripts (and `dev` where it has a dev server).

| Script               | What it does                                                          |
| -------------------- | --------------------------------------------------------------------- |
| `pnpm install`       | installs everything                                                   |
| `pnpm seed`          | creates and migrates the DB, then seeds demo data. Idempotent: it resets the DB file and reseeds. |
| `pnpm dev`           | starts backend (port 3001) and frontend (port 5173, proxies `/api` to 3001) |
| `pnpm build`         | builds shared, backend, frontend                                      |
| `pnpm start`         | runs the built backend (it also serves the built frontend)            |
| `pnpm test`          | runs the whole test suite across all packages                         |
| `pnpm lint`          | lint plus format check plus type check across all packages (`vp check` per package, plus the root files) |

## 4. Money, rates and points

All numbers are integers. There are no floats anywhere in storage or logic.

- Amounts are stored in **minor units** (öre): SEK 99.99 is `9999`. Field names end in `Minor`.
- Rates are stored as **integer thousandths** (`Milli`): 1 pt/SEK is `1000`, 1.5 is `1500`. A 2x multiplier is `2000`.
- Formula, using BigInt or otherwise overflow-safe integer math:

```
points = floor( amountMinor * earnRateMilli * multiplierMilli / (100 * 1000 * 1000) )
```

  The multiplier is `1000` when no campaign applies. Examples:
  - Gold, 9999 öre, campaign: 9999 × 1500 × 2000 / 1e8 = 299.97 → **299**
  - Gold, 9900 öre, no campaign: 9900 × 1500 × 1000 / 1e8 = 148.5 → **148**

- User input `"99.99"` is parsed from a string by `parseSekToMinor` (no `parseFloat`).
- Dates are plain `YYYY-MM-DD` strings end to end. No `Date` objects, no time zones. A campaign matches when `startDate <= txDate <= endDate` (string comparison is valid for ISO dates). Both ends are inclusive.
- If several campaigns match a transaction (same tier, overlapping dates), the one with the **highest multiplier** wins. Campaigns do not stack. The tie-breaker is the lowest campaign ID.
- Each stored transaction keeps a **snapshot** of what it was calculated with: `tierCode`, `earnRateMilli`, `campaignId` (nullable) and `multiplierMilli`. Later config changes never rewrite history.

## 5. Domain model and database (SQLite through Kysely)

Library choice for the SQLite driver is the backend agent's call. Check that it installs and runs on the pinned Node version. `better-sqlite3` is the default, with `node:sqlite` plus a small custom Kysely dialect as the fallback. Document the choice in the README.

Migrations are in-code Kysely migrations run on startup and by the seed command. Foreign keys are ON. WAL mode is on for file databases.

Tables:

**Rule for every ID: the database stores a plain integer, never the prefix.** `members.id`, `campaigns.id`, `transactions.id` and `users.id` are `INTEGER PRIMARY KEY` columns, and every foreign key to them is an `INTEGER` column. The text form `M-001`, `C-001`, `U-001` is **presentation only** (transactions have none: their integer key is internal, see section 22): it is produced by `formatId(prefix, n)` when a row leaves the backend as JSON, and parsed back to an integer by `parseId` when a request comes in. `tiers.code` (`SILVER`, `GOLD`) is a business code, not a sequence, and stays text. `sessions.id` is a random token, not a sequence, and stays text.

Tables:

- `tiers`: `code` TEXT PK (`SILVER`, `GOLD`), `name` TEXT, `earn_rate_milli` INTEGER > 0, `sort_order` INTEGER (CHECK 0 to 999, never negative)
- `members`: `id` INTEGER PK (1 is shown as `M-001`), `name` TEXT, `tier_code` TEXT FK, `created_at` TEXT
- `campaigns`: `id` INTEGER PK (shown as `C-001`), `name` TEXT, `start_date` TEXT, `end_date` TEXT (CHECK `start_date <= end_date`), `multiplier_milli` INTEGER >= 1000, `tier_codes` TEXT (JSON array of tier codes, **at least one required**, CHECK `json_valid(tier_codes) AND json_array_length(tier_codes) >= 1`), `active` INTEGER (0/1)
- `transactions`: `id` INTEGER PK AUTOINCREMENT (internal: joins and ordering, never in the API), `transaction_id` TEXT **UNIQUE NOT NULL** (the caller's transaction ID and idempotency key, section 22), `transaction_date` TEXT, `member_id` INTEGER FK, `tier_code` TEXT, `amount_minor` INTEGER CHECK > 0, `earn_rate_milli` INTEGER, `campaign_id` INTEGER NULL FK, `multiplier_milli` INTEGER, `points` INTEGER, `created_at` TEXT
- There is **no counter table**. `members`, `campaigns`, `transactions` and `users` use SQLite `INTEGER PRIMARY KEY AUTOINCREMENT`, so the database itself hands out the next number and never reuses one (the high-water mark lives in SQLite's own `sqlite_sequence` table).

In the API, `memberId` and the other member, campaign and user IDs are display strings (`"M-001"`). A transaction's `id` is the caller's own transaction ID (`"TX-001"`, `"POS-17-88231"`), not a number we generate. The conversion happens in one place per module (the repository mapping layer), never in SQL and never in the services' business logic. Services work with integers.

### Sequential IDs (AUTOINCREMENT)

- Display format: `<PREFIX>-<number zero-padded to at least 3 digits>`. After 999 it grows to `M-1000`. Padding is for display only. `M-007` and `M-0007` are the same number (7), so they are the **same ID** and the response uses the canonical `M-007`. This applies to members, campaigns and users. Transaction IDs are free-form and matched exactly (section 22).
- Parsing: an incoming ID must match `^<PREFIX>-\d{3,}$`, the number must be a safe integer from 1 (there is no other cap: `M-1000000000` is a valid ID), and it is stored as an integer. Anything else is a 400 on that field.
- **Members, campaigns and users:** the application inserts the row **without** an id and SQLite assigns the next number (AUTOINCREMENT: always higher than any number ever used, never reused after a delete). The new id is read back from the insert (`RETURNING id`) and formatted for the response.
- **Transactions:** the row is inserted without an `id`, like members, so SQLite assigns the internal integer key (never shown). The number the caller sends is stored in `transaction_id`, which is `UNIQUE`, and that is what makes registration idempotent: see section 22.
- **Collision detection** for members, campaigns and users is the primary key. For transactions it is the `UNIQUE` index on `transaction_id`: the insert is `INSERT ... ON CONFLICT (transaction_id) DO NOTHING RETURNING id`, so a second insert with the same ID writes nothing, and the service answers with the first transaction (200) or, when the details differ, a 409 `TRANSACTION_ID_REUSED`. Nothing is written twice, so points are never awarded twice. A request that fails (409, validation, rolled back) does not consume a number, because the `sqlite_sequence` update is part of the same database transaction.
- There is no cap on the automatic numbers: SQLite's integer is 64 bit, and the display ID just gets longer.
- Sorting by ID in SQL is numeric by construction.
- Seed and tests must prove: no column in the schema contains a prefix (a test that inspects `sqlite_master` and all stored ID values is required), the schema has no `id_counters` table, the API returns `"M-001"` style member IDs and the caller's own transaction IDs, and deleting the newest member does not let its number be reused. The transaction ID tests are listed in section 22.

## 6. REST API

Base path `/api/v1`. JSON only. Swagger UI at `/docs` and the raw OpenAPI document at `/docs/json`. Schemas are TypeBox schemas (plain JSON Schema) defined in `@aitdemo/shared` and wired into Fastify with `@fastify/type-provider-typebox` (see section 21), so the OpenAPI document, validation and TypeScript types come from one source. The frontend imports the same schemas.

Error envelope for every non-2xx response:

```ts
interface ApiErrorBody {
  error: {
    code: ApiErrorCode;        // 'VALIDATION_ERROR' | 'NOT_FOUND' | 'TRANSACTION_ID_REUSED' | 'CONFLICT' | 'INTERNAL'
    message: string;           // human readable, safe to show
    fieldErrors?: Record<string, string[]>; // for VALIDATION_ERROR, keyed by request field
  };
}
```

HTTP codes: 400 validation, 404 not found, 409 conflict (including a transaction ID reused for a different transaction), 500 internal (no stack in the body).

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/health` | `{ status: 'ok' }` |
| GET | `/tiers` | list tiers |
| PATCH | `/tiers/:code` | update `name`, `earnRateMilli` |
| GET / POST | `/members` | list, create (`name`, `tierCode`) |
| GET / PATCH / DELETE | `/members/:id` | delete is refused with 409 when the member has transactions |
| GET / POST | `/campaigns` | list, create |
| GET / PATCH / DELETE | `/campaigns/:id` | delete is refused with 409 when transactions reference it. Deactivate instead. |
| GET | `/transactions` | query `memberId?`, `dateFrom?`, `dateTo?`. Sorted by date desc, then newest registered first. Returns `{ items: TransactionDto[] }`. |
| POST | `/transactions` | register a transaction. Idempotent on `id` (section 22): **201** + `TransactionDto` for a new ID, **200** + the original `TransactionDto` (header `Idempotent-Replayed: true`) for the same ID with the same details, **409 `TRANSACTION_ID_REUSED`** for the same ID with different details |
| GET | `/transactions/:id` | one transaction, by the caller's transaction ID |
| POST | `/points/preview` | same body as the POST except no `id`, returns `PointsBreakdownDto`. Writes nothing. |

DTOs (defined as TypeBox schemas in shared, types are inferred from them with `Static`):

```ts
interface TransactionDto {
  id: string;                 // the caller's transaction ID, e.g. 'TX-001' or 'POS-17-88231' (section 22)
  transactionDate: string;    // 'YYYY-MM-DD'
  memberId: string;
  memberName: string;
  tierCode: string;           // snapshot
  tierName: string;           // 'Silver'
  amountMinor: number;
  earnRateMilli: number;
  campaignId: string | null;
  campaignName: string | null;
  multiplierMilli: number;
  points: number;
  createdAt: string;          // ISO 8601 UTC instant, e.g. 2026-03-10T12:00:00.000Z (the only value with a time of day)
}
interface CreateTransactionRequest { id: string; transactionDate: string; memberId: string; amount: string } // amount: decimal SEK string, e.g. "99.99"
interface PointsBreakdownDto { amountMinor: number; earnRateMilli: number; campaignId: string | null; campaignName: string | null; multiplierMilli: number; points: number }
```

Request validation for `POST /transactions` (all failures are `400 VALIDATION_ERROR` with `fieldErrors`, unknown member is `400` on `memberId`, not 404):

- `id`: required, the caller's transaction ID: 1 to 64 characters, letters, digits and `. _ : / -`, starting with a letter or digit, trimmed, matched exactly (section 22)
- `transactionDate`: required, valid real calendar date `YYYY-MM-DD` (reject `2026-02-30`)
- `memberId`: required, must exist
- `amount`: required string, `^\d+(\.\d{1,2})?$`, parsed value > 0, reasonable upper bound (below `Number.MAX_SAFE_INTEGER` after all rate maths, for example SEK 10,000,000)

`amount` goes over the wire as a **string** to avoid float rounding. Responses use `amountMinor`.

Backend code layout: `src/app.ts` builds the Fastify instance (injectable DB, used by tests), `src/server.ts` starts it, `src/db/` has the Kysely types, migrations and connection, `src/modules/<feature>/` has routes plus service plus repository, `src/scripts/seed.ts`. In production mode the backend serves `apps/frontend/dist` as static files with an SPA fallback, excluding `/api` and `/docs`. CORS is not needed in dev (Vite proxy).

## 7. Shared package (`@aitdemo/shared`)

Pure, runtime-agnostic, no Node-only APIs. Exports:

- TypeBox schemas plus inferred types for every request and response in §6
- `parseSekToMinor(input: string): number` (throws a typed error or returns a result type), `formatSek(minor: number): string`, `formatPoints`
- `calculatePoints({ amountMinor, earnRateMilli, multiplierMilli }): number`
- `findApplicableCampaign({ campaigns, tierCode, date }): Campaign | null` (highest multiplier wins)
- `computePointsBreakdown({ tier, campaigns, date, amountMinor }): PointsBreakdown`, the single entry point used by the backend service and the frontend preview
- `formatId(prefix, n)`, `parseId`, `isValidDateString`
- `API_ERROR_CODES` and `ApiErrorBody`

It ships with a thorough unit test suite (see §9).

## 8. Frontend

React + TypeScript on Vite+, **shadcn/ui** (Tailwind CSS v4, Radix) for components, TanStack Query for server state, react-hook-form with the shared TypeBox schemas (through the shared `validate`) for forms, react-router for pages. Consume the API through a small typed client in `src/api/` that parses responses with the shared schemas. No `any`.

Pages (top nav):

1. **Transactions** (home): a register form (member select, transaction ID typed by the admin and not prefilled, date input, amount input) with a live **points preview** (calls `/points/preview`, debounced, shows rate, campaign applied and points). Below it the transactions table with columns Transaction ID, Date, Member ID, Member level, Amount (`SEK 99.99`), Points. A campaign badge appears on rows where a campaign applied. Submit shows a success toast and refreshes the list. A replay of an already registered ID (200) shows "Transaction X was already registered. No points were added.". On `409 TRANSACTION_ID_REUSED` the ID field shows an inline error ("Transaction ID TX-003 was already used for a different transaction") and the form keeps its data (section 22). Server `fieldErrors` map onto fields.
2. **Members**: table plus create, edit and delete dialogs.
3. **Campaigns**: table plus create, edit, delete and activate/deactivate dialogs. Fields: name, start date, end date, multiplier (entered as decimal like `2` or `1.5`, stored as milli), applicable tiers (checkboxes, **at least one must be selected**; a "Select all tiers" button ticks every box so that applying a campaign to all tiers is still an explicit choice).
4. **Tiers**: edit name and earn rate (decimal points per SEK, stored as milli).

States: loading skeletons, empty states, error states. Accessible (labels, `aria-live` for errors). No dark-mode requirement, but tokens must not block it.

### Design tokens

`apps/frontend/src/styles/tokens.css` is the only place raw colour values appear. Layers:

1. **Primitives**: `--color-brand-50…900`, `--color-accent-*`, and neutrals.
2. **Semantic tokens**: `--color-bg`, `--color-surface`, `--color-text`, `--color-text-muted`, `--color-border`, `--color-primary`, `--color-primary-foreground`, `--color-success`, `--color-danger`, `--color-warning`, `--color-focus-ring`.
3. **Domain tokens**: `--color-tier-silver`, `--color-tier-gold`, `--color-campaign`, plus their `-foreground` and `-subtle` variants.
4. Radius, spacing, shadow and font tokens.

The shadcn variables (`--background`, `--primary`, and so on) and the Tailwind v4 `@theme` block are mapped **from** these tokens. Components never contain hex values.

**Brand (supplied by the owner):** the accent colour is **orange**, sampled from the supplied logo as `#F99D1C` (RGB 249, 157, 28). The logo is at `assets/brand/logo.svg` (an SVG wrapper around an embedded PNG, 138×31: a **white** wordmark plus the orange star, on a **transparent** background). Because the wordmark is white, it needs a **dark surface** behind it in every theme (the ink brand band at the top of the sidebar). Copy it to `apps/frontend/public/`. Do not edit or recolour it.

- The brand orange is the accent (`--color-accent-*` scale built around `#F99D1C`, which is the 500 step). Use it for the primary call to action, focus ring, active nav indicator and highlights.
- White text on `#F99D1C` has poor contrast (about 2:1). Text on orange surfaces is the dark ink colour (WCAG AA, 4.5:1 for body text), never white. Check it.
- Neutrals: a warm near-black ink (for text and the header) and warm grey surfaces. The primary shadcn `--primary` maps to the orange accent with ink foreground. If a dark primary is better for text-heavy buttons, use ink as a secondary button style.
- Tier colours: Silver is a cool grey, Gold is a deeper amber that is clearly distinct from the brand orange (for example around `#B8860B`/`#D4A017`), so tier badges are never confused with the brand accent. The campaign colour is a contrasting teal or violet. Pick values, check contrast, and put them in the domain tokens.
- Re-theming means editing only the primitives block. A comment at the top of `tokens.css` explains how (not the README).

## 9. Testing (a full suite, all runnable with `pnpm test`)

Test runner: Vitest through `vp test`.

**shared (unit)**
- `calculatePoints` and `computePointsBreakdown`: every row of the expected-results table; Silver and Gold at base rate; floor happens once, after the multiplier (e.g. 99 SEK Gold = 148, 99.99 SEK Gold in March = 299); campaign boundaries: 2026-02-28 (no), 2026-03-01 (yes), 2026-03-31 (yes), 2026-04-01 (no); Silver unaffected by a Gold-only campaign; a campaign applies only to the tiers it lists, a campaign listing both tiers applies to both, and a campaign with an empty tier list applies to **no** tier (defensive, the API rejects it); overlapping campaigns pick the highest multiplier; inactive campaigns are ignored (when the caller passes only active ones); large amounts do not lose precision; 1 öre amounts floor to 0.
- `parseSekToMinor`: `"100"`, `"99.9"`, `"99.99"`, `"0.01"` ok; `"0"`, `"-1"`, `"1.234"`, `"1,5"`, `"abc"`, `""`, `" 1"`, `"1e3"` rejected.
- `isValidDateString`: leap day 2028-02-29 ok, 2026-02-29 and 2026-02-30 rejected, `2026-3-1` rejected.
- ID formatting and parsing.

**backend (integration, Fastify `inject` with an in-memory SQLite and the real migrations)**
- Seed produces exactly the §1 table.
- POST happy paths (Silver, Gold, campaign boundaries) check the stored snapshot fields.
- Validation: missing/blank ID, bad ID format (a space, a leading dash, too long), bad date, impossible date, unknown member, zero, negative, 3 decimals, non-numeric amount, a numeric (non-string) amount. Each returns 400 with the right `fieldErrors` key.
- Idempotency: a second identical POST returns 200 with the original transaction, the row count is unchanged, and points were not awarded twice. The same ID with a different member, date or amount returns 409 `TRANSACTION_ID_REUSED`. See section 22 for the full list.
- Concurrent duplicate: `Promise.all` of identical POSTs gives exactly one 201 and the rest 200 with the same body.
- Sequential IDs: creating members and campaigns gives `M-003`, `C-002`; deleting the newest member does not let its number be reused.
- Config changes: change a campaign's dates or multiplier and later transactions use it, earlier transactions keep their snapshot. Deleting a member with transactions returns 409.
- Persistence: a file-backed DB survives closing and reopening the app (uses a temp file).
- Swagger: `/docs/json` is valid and lists the main paths.

**frontend (Vitest + Testing Library + jsdom, API mocked at the fetch layer, for example with MSW)**
- Transaction form: an empty ID field (no prefill, no placeholder), validation messages, successful submit, the already-registered toast, the reused-ID inline error, preview rendering.
- Table renders the formatted amount, level, points and campaign badge.
- Campaign dialog converts the multiplier decimal to milli correctly.

Optional if time allows: one Playwright smoke test of the whole flow. This is not required for the pass condition.

## 10. README (written last)

Must contain: required Node version; install, seed, dev, build, start, test and lint commands; how the sample data and database are created (seed command, DB path, reset behaviour); **the order the work was done in and which working flow was verified first** (pure points calculation → DB and POST /transactions with idempotent handling of the transaction ID → UI form); key technical choices and assumptions (minor units, milli rates, snapshot, no stacking, ISO date strings, TypeBox schemas as the single source of truth, ID generation and collision handling, SQLite driver choice); what was tested automatically, manually, and what remains; "if usage grows" notes (Postgres, identity columns or sequences instead of AUTOINCREMENT, pagination and indexes, a points ledger with credit and reversal entries; idempotency is built, section 22); an **AI in my work** section with placeholders for the owner to fill in (tools used, what they helped with, how results were checked, one concrete example of correcting a suggestion). Do not invent that last example. Leave it as clearly marked TODO text.

## 11. Working agreements for every agent

- Windows 11 host, Node on PATH, pnpm available. Use PowerShell-safe commands. Scripts in package.json must work on Windows (no `rm -rf`, no `VAR=x cmd`; use `cross-env` or Node scripts).
- Stay inside your assigned directories. Do not edit another agent's files. If you need a change in `packages/shared`, make the smallest possible additive change and list it in your report.
- Never commit, never `git init`, never push.
- No `any`, no `@ts-ignore`, no unexplained `eslint-disable`/`oxlint-disable`.
- Do not leave TODO stubs. Everything described for your area must work.
- Run `pnpm lint` and `pnpm test` for your area before reporting. Report what you actually ran and the real output summary, including failures you could not fix.
- No secrets in the repo. The DB file, `node_modules` and `.turbo` are gitignored.

## 12. Login and roles (added by the owner after the first spec)

The brief had no login. The owner wants a login screen and two kinds of account so the different views can be shown. This is an extension and the README says so.

### Accounts

- Two roles: `ADMIN` and `MEMBER` (shown in the UI as "Admin" and "User").
- `ADMIN` does everything described in sections 6 and 8.
- `MEMBER` is linked to exactly one member (`memberId`). A member user sees **only their own data, read-only**: their own transactions with points (and a total of the points shown), plus the campaigns (read-only) and the tier rates (read-only). A member user cannot register, edit, delete or preview anything, and cannot see other members' transactions.

### Data

New table `users`: `id` INTEGER PK (shown as `U-001`, AUTOINCREMENT like the others, prefix `U` added to the display scheme), `username` TEXT UNIQUE NOT NULL (case-insensitive, stored lower-case), `display_name` TEXT, `password_hash` TEXT, `role` TEXT CHECK in (`ADMIN`,`MEMBER`), `member_id` INTEGER NULL FK (must be set when role is `MEMBER`, null for `ADMIN`; enforce with a CHECK), `created_at` TEXT.
New table `sessions`: `id` TEXT PK (32 random bytes, hex, from `crypto.randomBytes`), `user_id` INTEGER FK, `created_at` TEXT, `expires_at` TEXT. Sessions last 8 hours. Expired rows are ignored and purged opportunistically.

Passwords are hashed with `scrypt` from `node:crypto` (random 16-byte salt, stored as `scrypt$N$r$p$salt$hash`, compared with `timingSafeEqual`). No new native dependency. Never log or return hashes.

### Session mechanism

An opaque random session ID in an **HTTP-only, SameSite=Lax, path=/ cookie named `sid`**, looked up in the `sessions` table. `Secure` is set when `COOKIE_SECURE=true` (default false, because the prototype runs over plain http on localhost). No signing secret is needed because the cookie holds nothing but a random ID. Use `@fastify/cookie`. CSRF: state-changing routes also require the header `X-Requested-With: aitdemo` (the frontend client always sends it), which a cross-site form cannot set. Document this in the README.

### Endpoints (all under `/api/v1`)

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/auth/login` | body `{ username, password }`. 200 + `{ user: AuthUser }` and `Set-Cookie`. Wrong user or password: 401 `UNAUTHENTICATED`, always the same message "Invalid username or password" (no user enumeration), and a similar response time (hash a dummy when the user does not exist). |
| POST | `/auth/logout` | deletes the session, clears the cookie, 204. Always 204. |
| GET | `/auth/me` | 200 + `{ user: AuthUser }`, or 401 `UNAUTHENTICATED` when there is no valid session. |

```ts
interface AuthUser { id: string; username: string; displayName: string; role: 'ADMIN' | 'MEMBER'; memberId: string | null }
```

Add two codes to `API_ERROR_CODES`: `UNAUTHENTICATED` (401) and `FORBIDDEN` (403). The shared package gets the schemas `loginRequestSchema`, `authUserSchema`, `loginResponseSchema`, `meResponseSchema`, `userRoleSchema` and `UserRole`/`AuthUser`/`LoginRequest` types (the orchestrator adds these before the backend and frontend agents start; they own the rest).

### Authorization matrix

Every route under `/api/v1` except `/health`, `/auth/login` and `/auth/logout` requires a valid session (401 otherwise). `/docs` and `/docs/json` stay public, and the OpenAPI document declares a `cookieAuth` security scheme and marks the protected routes.

| Route | ADMIN | MEMBER |
| --- | --- | --- |
| `GET /tiers` | yes | yes |
| `PATCH /tiers/:code` | yes | 403 |
| `GET /members`, `POST /members`, `PATCH/DELETE /members/:id` | yes | 403 |
| `GET /members/:id` | yes | only their own `memberId`, otherwise 404 |
| `GET /campaigns`, `GET /campaigns/:id` | yes (all) | yes, **active campaigns only** |
| `POST/PATCH/DELETE /campaigns...` | yes | 403 |
| `GET /transactions` | yes (optional filters) | always forced to their own `memberId`. If the query asks for another `memberId`: 403. |
| `GET /transactions/:id` | yes | only their own, otherwise 404 (do not leak existence) |
| `POST /transactions`, `POST /points/preview` | yes | 403 |

Authorization is enforced in the backend (a `requireAuth` / `requireRole` preHandler plus scoping in the service), never only in the UI.

### Seed users (demo only)

The seed command also creates these accounts and prints them. The passwords are demo values in `seed.ts`, not secrets.

| Username | Password | Role | Member |
| --- | --- | --- | --- |
| `admin` | `admin123` | ADMIN | none |
| `anna` | `anna123` | MEMBER | M-001 (Silver, Anna Svensson) |
| `erik` | `erik123` | MEMBER | M-002 (Gold, Erik Lindqvist) |

The login screen shows these demo credentials with a one-click "fill in" button for each (the owner asked for that). The README states that this is for the demo only and must be removed for any real use.

### Frontend

- `/login` page (no sidebar), brand logo, username and password fields, error message on a wrong login, demo-account quick-fill buttons. If already signed in, redirect to the role's home.
- An `AuthProvider` loads `/auth/me` at start. A `RequireAuth` route wrapper redirects to `/login` (keeping the intended path) when signed out, and a `RequireRole` wrapper redirects to the role home when the role is wrong. Any 401 from the API client clears the session and returns to `/login`.
- **Left sidebar navigation** (shadcn `sidebar`), items filtered by role:
  - ADMIN: Transactions, Members, Campaigns, Tiers.
  - MEMBER: My transactions (read-only table plus total points), Campaigns (read-only, active), Rates (read-only tiers).
  - Sidebar footer: user name, role badge, sign out.
- The member's own pages never show the register form, member IDs of others, or edit controls.

### Tests (added to section 9)

Backend: login success sets the cookie with `HttpOnly` and `SameSite=Lax`; wrong password and unknown user give identical 401 bodies; logout invalidates the session; an expired session is rejected; a table-driven test over **every** protected route proves 401 without a session; MEMBER gets 403 on every write route and on admin lists; a MEMBER cannot read another member's transactions (403 on filter, 404 on id); a MEMBER sees only active campaigns; missing `X-Requested-With` on a write is rejected; password hashing round trip and tamper test; seed creates the 3 users. Frontend: login form (success, failure, quick-fill), redirects for signed-out and wrong-role users, role-filtered sidebar for both roles, member pages are read-only, 401 clears the session.

## 13. UI changes requested by the owner (after the first frontend pass)

These override anything earlier in this file that disagrees (section 8's "dark ink on orange" and the `SEK 99.99` examples).

1. **White text on orange buttons.** Primary (orange) buttons and every other surface filled with the brand orange use **white text** (`--color-primary-foreground: #fff`, semibold). This is the owner's explicit choice. White on `#F99D1C` is about **2.1:1**, which fails WCAG AA for normal text (4.5:1). Keep it as a single token so it is a one-line change if the owner reconsiders, and add a comment with the measured ratio next to the token. Do not silently darken the orange. The alternative (a deeper orange such as `accent-700` for the fill) is noted in a comment next to the token.
2. **Searchable member dropdown.** The member select in the register form becomes a shadcn **Combobox** (Popover + Command / cmdk). It filters as you type on member ID, name and tier name (`M-002`, `Erik`, `gold`), is fully keyboard-operable (arrow keys, Enter, Escape), has an accessible label, shows "No member found" for no match, and shows the selected member as `M-002 · Erik Lindqvist (Gold)`. The same component is reused for the member filter above the table.
3. **Sortable transactions table.** Click a column header to sort ascending, again for descending, a third click returns to the default (date, newest first, then newest registered first). Sorting is client-side on the loaded list. Columns: Transaction ID (natural order: digit runs compare as numbers, so `TX-1000` sorts after `TX-999`), Date, Member ID (numeric-aware), Member level (by tier sort order, not alphabetically), Amount (by `amountMinor`), Points (numeric). Headers are real `<button>`s inside `<th aria-sort="ascending|descending|none">`, with a visible arrow icon. Sorting is stable. The same table component is used on the member's own transactions page. Add tests for each column and for the three-click cycle.
4. **Currency after the amount.** Amounts display as `100 SEK` and `99.99 SEK` (number first, a non-breaking space, then the currency code), everywhere: tables, preview, toasts, the CLI seed table, README examples. `formatSek` in `@aitdemo/shared` changes to this format, and its tests and every test that asserted `SEK 100` are updated (backend seed table output included). The amount input shows a fixed `SEK` suffix after the field. The assignment's example table in section 1 is the original brief and is left as it is.
5. **Dark mode, swappable at the top.** A theme toggle in the top bar (right side) with three choices: Light, Dark, System (default System). Stored in `localStorage` (`theme`), applied as a `dark` class on `<html>`, with a tiny inline script in `index.html` that sets it before first paint to avoid a flash. `tokens.css` gets a `.dark` block that redefines only the **semantic and domain tokens** (backgrounds, surfaces, text, borders, tier badges, campaign colour, sidebar); the primitives are unchanged. All shadcn components follow automatically. The brand orange stays the same orange, white text on it as in item 1. The logo has a white wordmark on a transparent background, so it keeps sitting on the ink brand band at the top of the sidebar in both themes. No logo chip is needed and it is never recoloured. Contrast of text on every dark surface is checked with the existing contrast script (AA, 4.5:1) and the numbers noted.
6. **User avatar at the top right.** The top bar's right side holds, in order: the theme toggle, then the user **avatar** (shadcn Avatar with the user's initials on a deterministic brand-palette colour, since there are no photos). Clicking it opens a menu with the display name, username, a role badge (Admin / User), the linked member for a User (for example `M-001 · Silver`), and **Sign out**. This depends on login (section 12), so it is built together with it. It is not built before login exists, and there is no stubbed user.
7. **Left sidebar navigation** (already requested, section 12): the top bar then contains only the sidebar trigger and page title on the left, and the theme toggle and avatar on the right.

## 14. Dashboard (landing page after login)

Both roles land on a **Dashboard** (route `/`) after signing in. It is the first sidebar item. The transactions page moves to `/transactions`. A signed-in user who opens `/login` is sent to `/`.

- ADMIN sees KPIs for the whole shop. MEMBER sees the same KPIs for **their own** transactions only (scope enforced in the backend).
- No period filter in this version (all time). The monthly chart gives the time view. Note "filters" in the README's growth notes.

### Endpoint

`GET /api/v1/dashboard` (any signed-in user, 401 otherwise). The response is scoped by the session role, never by a query parameter.

```ts
interface DashboardDto {
  scope: 'ALL' | 'MEMBER';
  member: { id: string; name: string; tierCode: string; tierName: string; earnRateMilli: number } | null; // MEMBER scope only
  kpis: {
    transactionCount: number;
    totalAmountMinor: number;
    totalPoints: number;
    averagePoints: number;            // totalPoints / transactionCount, one decimal, 0 when there are no transactions
    campaignTransactionCount: number; // transactions with campaignId set
    campaignBonusPoints: number;      // sum of (points - points the same transaction earns at multiplier 1000), always >= 0
    memberCount: number | null;       // ALL scope: members in the shop. MEMBER scope: null
  };
  pointsByMonth: { month: string; transactionCount: number; amountMinor: number; points: number; bonusPoints: number }[]; // month 'YYYY-MM', ascending, empty months between the first and last month included with zeros
  pointsByTier: { tierCode: string; tierName: string; transactionCount: number; points: number }[]; // tiers ordered by sort_order, every tier present (zeros allowed). MEMBER scope: their current tier plus any tier that appears in their history (the tier snapshot), in tier order.
  topMembers: { memberId: string; memberName: string; tierName: string; transactionCount: number; points: number }[]; // ALL scope: top 5 by points, ties by member id. MEMBER scope: empty array.
  recentTransactions: TransactionDto[]; // 5 newest (date desc, id desc)
  campaigns: CampaignDto[];             // active campaigns. MEMBER scope: only those that apply to their tier
}
```

Rules: integer maths for money and points (`averagePoints` is the only derived decimal: `Math.round(totalPoints * 10 / count) / 10`, display only). Months come from the `YYYY-MM` prefix of the date string, no `Date` objects and no time zones. The bonus points per transaction use the snapshot on the row (`earnRateMilli`, `multiplierMilli`) with the shared `calculatePoints`, so history never changes when configuration changes. Add the TypeBox schemas (`dashboardDtoSchema` and the inferred types) to `@aitdemo/shared`. **The dashboard never scans `transactions` for its KPIs.** Every number comes from the aggregate tables below, so the cost of the endpoint does not grow with the number of transactions (see "Aggregate tables").

### Aggregate tables (KPIs are pre-computed)

Three small, narrow tables hold the running totals. They are written in the **same database transaction** as the transaction row, so they can never disagree with it, and because transactions are immutable they are only ever **incremented** (never decremented or recalculated per request).

| Table | Key | Used for |
| --- | --- | --- |
| `kpi_month_tier` | `(month TEXT 'YYYY-MM', tier_code TEXT)` | ALL scope: headline KPIs (sum over the table, tiny: months x tiers), points by month, points by tier |
| `kpi_member_month` | `(member_id INTEGER, month TEXT, tier_code TEXT)` | MEMBER scope: that member's KPIs and monthly chart (read by `member_id` prefix of the PK) |
| `kpi_member_total` | `(member_id INTEGER PRIMARY KEY)` | member totals in O(1) and the **top members** list through an index on `(points DESC, member_id)` |

Columns on all three (all `INTEGER NOT NULL DEFAULT 0`): `transaction_count`, `amount_minor`, `points`, `bonus_points`, `campaign_transaction_count`. `tier_code` in the key is the tier **snapshot on the transaction** (a member who changes tier keeps their history under the old tier). Foreign keys: `member_id` to `members` with RESTRICT, `tier_code` to `tiers`.

- **Maintenance:** inside `createTransaction`, after the insert, run three upserts (`INSERT ... ON CONFLICT DO UPDATE SET col = col + excluded.col`) with this transaction's deltas: count 1, `amount_minor`, `points`, `bonus_points = points - calculatePoints(amountMinor, earnRateMilli, 1000)` (shared function, so the bonus is never below 0), and `campaign_transaction_count` 1 when a campaign applied. A failed insert (duplicate, validation) rolls everything back, so no aggregate moves. No other code path writes these tables.
- **Reads:** the dashboard reads only these tables plus tiny config tables, plus two bounded index lookups on `transactions` for `recentTransactions` (5 newest, using an index on `(transaction_date DESC, id DESC)`, and for MEMBER scope `(member_id, transaction_date DESC, id DESC)`) with `LIMIT 5`. `memberCount` counts `members` (a small table). Months without activity are filled with zeros in the service, not stored.
- **Not immutable, but protected:** the aggregate tables are derived data and may be rebuilt. They are written only by the service function above and by the rebuild below. Document that in a comment on the migration.
- **Rebuild and reconcile:** `pnpm --filter @aitdemo/backend kpi:rebuild` (also exposed as a function) truncates the three tables and recomputes them from `transactions` in one DB transaction (the only place a full scan is allowed), using the stored snapshot fields. The seed command registers transactions through the service, so the aggregates fill themselves, and then calls a **consistency check** that compares the aggregates with a `GROUP BY` over the raw table and prints "KPI aggregates consistent" (or fails loudly).
- **Why this design, and its cost:** three small upserts per registered transaction buy dashboard reads that stay constant as data grows. **Measured cost** (2,000 registrations through the service, median of 7 runs, Node 26): about +79 microseconds per registration in memory (100 to 178 µs, +79%) and +126 µs on a WAL file (176 to 302 µs, +72%), re-measured after the counter table was removed. That is roughly 0.1 ms in absolute terms but not the "few percent" first assumed, so it is a real trade-off and not free. The alternatives are an asynchronous worker, materialised views or a columnar store. Synchronous upserts are the right choice here because they are exact and trivial. At very high write rates, a hot row (one store-month) becomes a contention point, and the document explains the async variant.

Tests for this part (in addition to the oracle table below): after a random sequence of 200 registrations (several members, tiers, campaigns, dates) the three tables equal a `GROUP BY` over `transactions` (property-style consistency test); a rejected, replayed or invalid request leaves the aggregates unchanged; `kpi:rebuild` after deliberately corrupting a row restores the same numbers; the dashboard KPI queries never read the `transactions` table apart from the two `LIMIT 5` lookups, proved with `EXPLAIN QUERY PLAN` (assert that no plan step is a `SCAN transactions` and that the recent-transactions plans use the intended index); and a scale test that inserts 50,000 rows through a fast bulk path, rebuilds, and checks the oracle-style invariants (sums match) while the dashboard response shape is unchanged.

### Expected values for the seeded database (use as test oracle)

| KPI | ALL scope | M-001 Anna (Silver) | M-002 Erik (Gold) |
| --- | --- | --- | --- |
| transactionCount | 5 | 2 | 3 |
| totalAmountMinor | 49899 | 20000 | 29899 |
| totalPoints | 797 | 200 | 597 |
| averagePoints | 159.4 | 100 | 199 |
| campaignTransactionCount | 1 | 0 | 1 |
| campaignBonusPoints | 150 (TX-004: 299 minus 149 at base rate) | 0 | 150 |
| memberCount | 2 | null | null |

`pointsByMonth` (ALL): `2026-02` 3 transactions, 29900 minor, 398 points, 0 bonus. `2026-03` 2 transactions, 19999 minor, 399 points, 150 bonus. `pointsByTier` (ALL): Silver 2 transactions 200 points, Gold 3 transactions 597 points. `topMembers` (ALL): Erik 597, then Anna 200. Silver sees the campaign list empty (the seeded campaign is Gold-only), Gold sees C-001.

### UI

- Page title "Dashboard", greeting with the display name. MEMBER scope also shows a small header card with their tier and earn rate ("Gold, 1.5 points per SEK").
- Row of **KPI cards** (shadcn Card): Total points, Transactions, Total spend (`498.99 SEK`), Average points per transaction, Campaign bonus points (with "from N campaign transactions"), and for ADMIN also Members. Each card has an icon, a label and a big number.
- **Points by month** chart (bars, points per month, bonus points as a stacked second segment) and **Points by tier** (ADMIN) built with the shadcn `chart` component (recharts). Chart colours come from tokens (`--chart-1..5` mapped from the brand orange, tier and campaign tokens), readable in light and dark. Every chart has an accessible text alternative (a visually hidden table or an `aria-label` summary) and a tooltip.
- ADMIN: **Top members** list. Both: **Recent transactions** (5, link "View all", ADMIN goes to `/transactions`, MEMBER to `/my-transactions`) and an **Active campaigns** panel (name, dates, multiplier, applicable tiers).
- States: skeletons while loading, an empty state for no transactions ("No transactions yet"), an error state with retry. Responsive: cards wrap to 1/2/3 columns.
- Amounts use the new `99.99 SEK` format.

### Tests

Backend: the oracle table above for the seeded DB in ALL scope and for both members (log in as each); MEMBER cannot influence scope (a `?memberId=` query is ignored or rejected); 401 without a session; empty database returns zeros and empty arrays without errors; months with no transactions between two active months appear with zeros; a changed campaign multiplier does not change the bonus of existing rows; bonus is never negative; a member with no transactions gets zeros. Frontend: KPI cards render the oracle numbers from a mocked response, ADMIN shows Members and Top members while MEMBER does not, empty and error states, chart text alternative present, role-based landing after login goes to `/`.

## 15. Transactions are immutable (owner requirement)

A registered transaction can never be edited or deleted: not by the API, not by the UI, and not by an ordinary statement to the database (a trigger rejects it). A DBA with schema access can still remove the triggers for an exceptional, recorded correction. To adjust an amount, the admin registers a **new transaction** with its own, new transaction ID (reusing the old one is a replay or a 409 `TRANSACTION_ID_REUSED`, never an edit: section 22). The original stays exactly as it was and keeps its points. There is **no credit, reversal or negative-amount system** in this prototype (amounts must stay positive, section 1), so a correction can only add a new record. The README says this plainly under "assumptions" and "if usage grows" (a ledger with credit/reversal entries linked to the original is the natural next step).

Three layers, each tested on its own:

1. **Database.** SQLite triggers on `transactions`: `BEFORE UPDATE` and `BEFORE DELETE` both do `SELECT RAISE(ABORT, 'transactions are immutable')`. They are created by the initial migration. Nothing in the application code path ever updates or deletes a transaction row (the repository has no update or delete function, and the seed command resets by replacing the database file, not by deleting rows). Foreign keys to `members` and `campaigns` use `RESTRICT`, so a delete cascade can never touch transactions either.
2. **API.** `PUT`, `PATCH` and `DELETE /api/v1/transactions/:id` are registered explicitly and answer **405 `IMMUTABLE_TRANSACTION`** with an `Allow: GET` header and the message "Transactions cannot be changed or deleted. Register a new transaction to adjust an amount." They show up in the Swagger UI with that response, so the rule is visible to API users. Order of checks: 401 without a session, 403 for a MEMBER, 405 for an ADMIN. The same 405 applies to `PUT/PATCH/DELETE /transactions` on the collection. Add `IMMUTABLE_TRANSACTION` (HTTP 405) to `API_ERROR_CODES` and its status map in `@aitdemo/shared`.
3. **UI.** The transactions table has no edit or delete controls anywhere (admin or member). The register page shows a short note under the form: "Transactions can't be edited or deleted. To correct an amount, register a new transaction." The table has a hover text on the lock icon of the ID column header explaining the same thing. Do not add disabled edit buttons.

What stays changeable, deliberately: members (name, tier), campaigns and tier rates can still change. Old transactions keep their **snapshot** (tier, rate, campaign, multiplier, points), so history never moves. The member's current name is looked up when displaying a row. That is a display join and not part of the stored record (note it in the README).

### Tests (added to section 9)

Backend: raw `UPDATE` and raw `DELETE` on a seeded transaction through the Kysely instance fail with the trigger message and the row is byte-for-byte unchanged afterwards; `PUT`/`PATCH`/`DELETE` on a transaction and on the collection give 405 `IMMUTABLE_TRANSACTION` with `Allow: GET` for ADMIN, 403 for MEMBER, 401 without a session; the list and the dashboard totals are unchanged after those attempts; a correction flow (post `TX-006` to adjust `TX-004`) leaves `TX-004` identical and adds a separate row; a migration test shows both triggers exist in `sqlite_master`; deleting a member that has transactions is still a 409 and transactions survive. Frontend: no edit/delete controls render in the table for either role, the immutability note is shown on the register page.

## 16. Date picker (owner requirement)

No browser-built-in date inputs (`<input type="date">`) anywhere. Every date field (transaction date, campaign start and end date, any date filter) uses the **shadcn date picker**: a `Popover` containing the shadcn `Calendar` (react-day-picker), opened from a button that shows the chosen date.

- **Value stays a `YYYY-MM-DD` string** at the component boundary (props `value: string | null`, `onChange(value: string | null)`), exactly what the shared schemas and the API use. react-day-picker works with `Date` objects, so the conversion is confined to one small module (`src/lib/date-string.ts`): string to a **local** `Date` with `new Date(year, monthIndex, day)`, and back with the local getters (`getFullYear`, `getMonth`, `getDate`). Never `toISOString()`, `Date.parse` of a bare date string, or `toLocaleDateString` for the stored value, because those shift the day across time zones. Validity checks use the shared `isValidDateString`.
- The button shows the date as `2026-03-01` (ISO, unambiguous) with a calendar icon. A placeholder "Pick a date" shows when empty. The calendar opens on the selected month (or the current month when empty), highlights today and the selection, and supports month and year navigation (a month/year dropdown caption, `captionLayout="dropdown"`, with a sensible year range such as 2020 to 2035). Week starts on Monday.
- Constraints: a campaign's end date picker disables days before its start date, and the start picker disables days after the end date. Show the validation message from the shared schema if the range is invalid.
- Accessible: the trigger is a labelled button (`aria-haspopup="dialog"`, shows the value to screen readers), the calendar grid is keyboard navigable (arrows, Page Up/Down, Home/End, Enter to pick, Escape to close and return focus to the trigger). It works inside dialogs (campaign create/edit) without clipping or focus-trap problems. Style it from tokens, in light and dark mode.
- It integrates with react-hook-form via a `Controller` or the shadcn `FormField`, with the error message and `aria-invalid` on the trigger.

### Tests

Unit tests for `date-string.ts` run with the process time zone forced to a far-off zone (set `TZ` in the test setup, for example `Pacific/Auckland` and `America/Los_Angeles`, and run the same assertions in both): `2026-03-01` round-trips unchanged, the end of the month (`2026-03-31`), a leap day (`2028-02-29`), the DST change days of both zones round-trip unchanged. Component tests: opening the popover, picking a day produces the exact string, the month/year dropdown works, a keyboard-only selection works, disabled days cannot be chosen (campaign range), the form shows the shared error for an empty required date, and no `input[type="date"]` exists anywhere in the rendered pages (a guard test over the rendered Transactions and Campaigns pages and dialogs).

## 17. Campaigns must name their tiers (owner requirement)

A campaign always lists the tiers it applies to explicitly. There is no "empty means every tier" shortcut, because the brief only describes a Gold campaign and an implicit rule is easy to get wrong. The brief says nothing about all-tier campaigns, so none are implied.

- **Shared:** `tierCodes` in the create schema is a **non-empty** array of known tier codes without duplicates. An empty array is a validation error on `tierCodes`: "Select at least one tier". `findApplicableCampaign` / `campaignApplies` treat a campaign with an empty tier list as applying to **no** tier (defensive only, it cannot be stored).
- **Database:** the CHECK in section 5 enforces at least one tier code. The seeded campaign lists `["GOLD"]`.
- **API:** `POST /campaigns` and `PATCH /campaigns/:id` reject an empty `tierCodes` with 400 `VALIDATION_ERROR` and `fieldErrors.tierCodes`. A tier code that does not exist is also a 400 on `tierCodes`. OpenAPI descriptions no longer mention "empty means every tier".
- **UI:** the campaign dialog shows the tier checkboxes under the label "Applicable tiers", with no extra help text (the owner found it redundant). Nothing is pre-ticked on create. Saving with none ticked shows "Select at least one tier" under the group and focuses it. A small "Select all tiers" button ticks every box (still an explicit choice, and it stores every tier code). The campaigns list shows the tier names as badges, never "All tiers".
- **Dashboard:** a MEMBER sees a campaign only when it lists their tier.
- **Tests:** shared (empty list never matches, non-empty list matches only listed tiers, schema rejects empty and duplicate and unknown codes), backend (400 on create and on patch, CHECK constraint rejects a raw insert with `[]`, seed campaign is `["GOLD"]`), frontend (nothing pre-ticked, error on save with none ticked, "Select all tiers" sends both codes, list shows tier badges). Remove or change any existing test that asserts "empty means all tiers".

## 18. README must-haves added during the build

The README (section 10) also has to contain these, each as its own short section. The owner asked for them, so they must not be left out or buried. Anything not listed here (campaign tier rules, the colour contrast choice, design tokens, the Vite+ and turbo split, timing) is deliberately **not** in the README: those live in docs/SPEC.md.

1. **Numbers in the database** (a section with a small table, one line per field): what `amount_minor` (öre), `earn_rate_milli` (points per SEK in thousandths: Silver 1000, Gold 1500) and `multiplier_milli` (campaign multiplier in thousandths: 2x is 2000) mean, why they are integers (no floating point rounding), the points formula `floor(amountMinor × earnRateMilli × multiplierMilli ÷ 100,000,000)` with the worked example for Gold, 99.99 SEK in March = 299 (and why rounding happens once at the end: rounding at each step would give 298), and the fact that each transaction stores a snapshot of the rate, campaign and multiplier it was calculated with. Explain that the UI accepts decimals (`1.5`, `2`) and converts them.
2. **IDs**: integers in the database, `M-001` style only at the API and UI boundary; the transaction ID is the caller's own and the idempotency key; point to sections 5 and 22 of this spec (collision handling).
3. **Immutable transactions**: no edit or delete, how to correct an amount (register a new transaction), no credit system yet; point to section 15 of this spec.
4. **Login and roles** (an extension beyond the brief): the demo accounts, what each role sees, point to section 12 of this spec.

## 19. Value ranges, examples and dates in the API docs (owner requirement)

The owner found invented values in the Swagger UI (`U-86575871871763339584321974768687628939416311102055300794614896914087198054705741908`, `6724-63-78`, `9007199254740991`, a negative `sortOrder`). Swagger UI makes up a value from a schema's `pattern`, or the safe-integer bounds, when the schema gives no example. The rules now are:

1. **IDs have no cap** beyond the safe-integer limit (`parseId` and `formatId` refuse a number above 9,007,199,254,740,991). The pattern is `\d{3,}`. The message is the same everywhere: `Member ID must look like M-001`. (Transaction IDs are free-form text and not part of this rule, section 22.)
2. **Every number and pattern string in a request or response schema has an explicit `example`** (`.meta({ example })`): `M-001`, `C-001`, `U-001`, `POS-17-88231` (a transaction ID), `2026-03-01`, `2026-03`, `9999` (amount in öre), `1500`, `2000`, `299`, and so on. A shared test walks every documented schema and fails on a missing or unrealistic example, and a backend test does the same over the live `/docs/json`.
3. **`sortOrder` is 0 to 999**, never negative (TypeBox `minimum: 0, maximum: 999`, a database CHECK, and `minimum: 0` in the OpenAPI document).
4. **Dates are `YYYY-MM-DD` everywhere**: the API, the database, the date picker, the tables and the forms. The dashboard groups by month and labels months `YYYY-MM` (for example `2026-03`) in the chart and its table, never `Mar 2026`. The one value with a time of day is the server's `createdAt` audit instant (ISO 8601 UTC); the UI only shows its date part as `YYYY-MM-DD`.
5. **The amount input has no placeholder.** The label, the fixed `SEK` suffix and the "Positive, at most 2 decimals." hint say what is expected.
6. The counts and sums in the dashboard response still allow any non-negative safe integer (`maximum` 9007199254740991 in the schema view): totals can legitimately grow, so the schema does not invent a lower cap. Only the example is realistic.

## 20. Sidebar, campaign label, one avatar, new tiers (owner requests)

1. **Sidebar resize.** The sidebar shows a rail/handle that suggests dragging, but dragging does nothing. Either make it work or remove it. Make it work: dragging the rail resizes the sidebar between 12rem and 24rem (default 16rem), the width is remembered in `localStorage`, double-click on the rail resets it, keyboard users can resize with the arrow keys when the rail is focused (`role="separator"`, `aria-valuenow`), and the existing click-to-collapse stays. It has no effect on mobile (the sheet).
2. **Campaign label in tables.** The transactions table (and the My transactions table and the dashboard's recent transactions) shows the campaign as a short badge **`C-001 · 2x`** (ID and multiplier), on the same line as the points, never the full campaign name (the long name made the row twice as tall). The badge is a link: an ADMIN goes to `/campaigns`, a MEMBER to their campaigns page, with the campaign highlighted or scrolled to (a `#C-001` fragment or `?campaign=C-001` is enough). The full name is the link's `title` and accessible name ("Campaign C-001, Gold double points, March 2026, 2x"). Nowhere in a table cell may a campaign name push the row to two lines: rows keep one line height.
3. **One avatar.** The avatar and user menu live **only** in the top bar (section 13.6). Remove the user block (avatar, name) from the sidebar footer. Sign out stays in the avatar menu.
4. **Create tiers.** The admin can add tiers on the Tiers page: a **New tier** button opens a dialog with Code (upper case letters, digits, `_`, permanent after creation), Name and Earn rate (points per SEK, a decimal such as `2` or `1.25`, converted to `earnRateMilli` like the edit dialog does). `POST /api/v1/tiers` (ADMIN only, 401 / 403 as for the other admin routes) takes `createTierRequestSchema` from `@aitdemo/shared` and answers `201` with the tier DTO. The server sets `sortOrder` to the highest existing value + 1 (0 for the first tier); above 999 is a 409 `CONFLICT`. A duplicate code is a 409 `CONFLICT` with the message `Tier PLATINUM already exists` (codes are compared exactly; they are upper case by schema). The new tier is immediately selectable for members and in campaigns, appears in the dashboard's tier list, and the KPI tables need nothing (rows appear on first use). Deleting tiers is not part of this change (members, campaigns and transactions refer to them). Document the route in Swagger with 201, 400, 401, 403, 409, 500.
5. **Schemas use TypeBox** across the project: see section 21.

## 21. Schemas and validation (TypeBox)

Every schema is a TypeBox schema in `@aitdemo/shared`. The validation messages, routes, status codes, error envelope, field names and examples below are part of the contract.

**Packages (in the pnpm catalog):** `typebox` ^1.4.8 (the 1.x package, not `@sinclair/typebox`), `@fastify/type-provider-typebox` ^6.3.1 (peers: `typebox` ^1.1.14, `ajv-formats`), `ajv-formats` ^3, and `@hookform/resolvers` (already in the catalog, it has a TypeBox resolver) **only if** it reproduces the shared messages exactly; otherwise a small resolver in the frontend that calls the shared `validate`.

**Decisions (made, do not reopen):**
1. **Same exported names.** `@aitdemo/shared` keeps exporting `transactionIdSchema`, `createTransactionRequestSchema`, `tierDtoSchema` and so on, and the inferred types `Transaction`, `TierDto`, ... (now `Static<typeof schema>`). Downstream code changes as little as possible.
2. **One validation entry point in shared:** `validate(schema, value): Result<T, FieldErrors>` (compiled once and cached per schema, uses TypeBox `Compile`/Ajv-compatible validation) and `toFieldErrors`-style mapping from the validator's errors to the existing `FieldErrors` shape (`{ amount: ['Amount must be greater than 0'] }`, `_form` for root errors, nested paths as today). There is no `.parse()` / `.safeParse()` method any more; shared exports small `parse` / `safeParse` helpers for tests and scripts.
3. **Messages live in one table in shared** (`messages.ts`), keyed by schema and rule, not scattered. Every message text that exists today stays word for word (shared, backend and frontend tests assert them; they are the oracle). Do not put the messages into the JSON Schema that Swagger shows unless they are standard JSON Schema annotations.
4. **Trimming and other input normalisation** (`name` is trimmed, login username is trimmed) is a shared `normalize` step that runs **before** validation, in the backend's preValidation and in the form resolver, so `'   '` is still "required".
5. **Cross-field and custom rules stay plain exported functions in shared** (date order, "at least one field", SEK string parsing, ID number check, unique tier codes, calendar-valid dates) called by `validate` for the schemas that need them, so backend, frontend and tests share them.
6. **Unknown properties in a request body are ignored (stripped).** Responses are serialised by the schema (properties not in the schema are not sent).
7. **Examples stay explicit** (`examples: [...]` or `example`, whichever the OpenAPI output of the chosen provider turns into a Swagger "Example Value"; the existing "every number and pattern string has a realistic example" tests keep passing, adapted to read the TypeBox schemas). Schemas are JSON Schema, so the shared `.meta()` helper disappears.
8. **Swagger/OpenAPI document:** same paths, methods and response codes. Diff `/docs/json` before and after: it may gain information, never lose any (descriptions, ranges, examples, required lists, the error envelope, `fieldErrors`).
9. **No functional change to the database, the API contract or the UI.** The frontend imports no schema library: forms use the shared `validate` (through the resolver).
10. **Coverage and lint rules are unchanged** (shared keeps its 100% gate; no `any`, no `no-unsafe-*` disabling; if a TypeBox type forces a cast, isolate it in one documented place).



**Addendum (owner): no placeholder text** in the New tier and Edit tier dialogs (code, name, earn rate) or in the amount field. The labels and the hints under the fields say what is expected.

## 22. Idempotent registration (owner decision)

Registering a transaction must never award points twice, however often a request is sent: a till that retries after a timeout, an admin who double-clicks, two requests that race.

**Two identifiers, two jobs.**

| | What | Who makes it | Where it is used |
| --- | --- | --- | --- |
| `transactions.id` | `INTEGER PRIMARY KEY AUTOINCREMENT` (SQLite's 64-bit integer, no cap) | the database | joins, ordering, internal references. **Never in the API.** |
| `transactions.transaction_id` | text, `UNIQUE NOT NULL`, 1 to 64 characters | the caller (shop, till, admin) | the transaction's **public ID** (`id` in every request and response) **and** its idempotency key |

So the JSON field `id` of a transaction is the caller's own ID (`"TX-001"`, `"POS-17-88231"`, a receipt number). The seed data keeps `TX-001` to `TX-005` as caller IDs.

**Format** (`TRANSACTION_ID_PATTERN` in shared): 1 to 64 characters, starts with a letter or digit, then letters, digits and `. _ : / -`. No spaces. Trimmed before validation. **Matching is exact and case sensitive** (`TX-007`, `tx-007` and `TX-0007` are three different IDs). Errors: `Transaction ID is required`, `Transaction ID must be at most 64 characters`, `Transaction ID may only use letters, digits and the characters . _ : / - (no spaces), and must start with a letter or digit`.

**`POST /transactions`**

| Situation | Result |
| --- | --- |
| New transaction ID | **201**, the transaction is written (row, snapshot, KPI totals), body is the transaction |
| ID exists and `memberId`, `transactionDate` and the amount (in öre, so `100` and `100.00` are equal) are all the same | **200**, header `Idempotent-Replayed: true`, body is the **original stored transaction** (its original points, tier and campaign snapshot; nothing is recalculated). Nothing is written and no KPI total moves. |
| ID exists but member, date or amount differ | **409 `TRANSACTION_ID_REUSED`**, message `Transaction ID X was already used for a different transaction`. Nothing is written. |
| Invalid body (bad ID format, unknown member, bad amount) | 400 as before. Validation runs before the insert, so a replay of a request that is now invalid is a 400. |
| Two identical requests at the same time | exactly one row. One request gets 201, the other 200 with `Idempotent-Replayed: true`. The UNIQUE index decides; the loser's insert writes nothing and it re-reads the winner's row. Two requests with the same ID and different details: one 201, the other 409. |

**How it is written (SQLite).** One statement, no "does it exist?" query first: `INSERT ... ON CONFLICT (transaction_id) DO NOTHING RETURNING id`. A returned row means the ID was new (KPI totals are added, 201). No row means the ID existed and nothing was written: the stored row is read and compared (200 or 409). There is no unique-violation `catch` and no separate race path.

Points, tier and campaign are **not** compared: they are derived and may legitimately differ on a replay if a tier or campaign changed in between. The first answer stays the answer.

**Kept:** immutability (section 15) unchanged, with triggers on the table; `GET /transactions/:id` takes the caller's transaction ID (404 when it does not exist, and for a member user's other-member transactions); list order is transaction date newest first, then **newest registered first** (the internal key descending); member scoping; points rules; KPI aggregates (written once per new row, never on a replay).

**The primary key does not run out in practice.** `transactions.id` is never shown, so it has no cap and no range CHECK (nor do members, campaigns and users: their display ID just gets longer). It is SQLite's signed 64-bit integer: up to 9,223,372,036,854,775,807 (about 9.2 × 10^18; SQLite has no separate `bigint` type). **Skipped numbers:** a replay (`DO NOTHING`) commits without a row and still moves the `AUTOINCREMENT` counter up by one, so the internal keys can have gaps. Nothing shows the key, and even a million skipped numbers per second would take about 292,000 years to use the range up. A request that is refused with a 409 is rolled back and skips nothing. The brief says nothing about the primary key; this is a design choice.

**UI.** The Register form's "Transaction ID" is typed by the admin and **not prefilled**; there is no placeholder text. A hint under the field says it is the shop's own ID and that registering it again does not award points twice. On 201 the toast is `Transaction X registered` as before. On a 200 replay the toast is `Transaction X was already registered. No points were added.` and the list is refreshed. On the 409 the message is shown on the Transaction ID field. The form is reset after both successes.

**Scope in this prototype.** One shop, so the unique key is global. A multi-shop system scopes it by `(tenant, store)`.

**Tests (all layers, SPEC section 19 rules apply):** shared (format, trimming, exact matching), backend (201 then 200 replay with identical body and one row; replay does not change KPIs, the row count or `createdAt` (it may skip an internal key, which is allowed); the internal key goes past 999,999,999 and 2^32; replay after a tier change returns the old points; same ID with a different member, date, amount; `100` versus `100.00`; 20 concurrent identical requests give one row, one 201, nineteen 200; concurrent same ID different amount gives one row; invalid body is still 400; unknown member; `PUT/PATCH/DELETE` answer 405; the internal integer key never appears in any response; the UNIQUE index and the NOT NULL are in the schema guard test; the seed), frontend (the form has no prefill and no placeholder; the idempotent toast; the 409 on the field; double click registers once).
