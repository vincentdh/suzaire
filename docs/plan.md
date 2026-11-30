# Suzaire: product plan

Roadmap for turning Suzaire from a local, single-user MVP into a hosted,
multi-user product.

**Progress (2026-11-29): steps 1 to 7 are done and merged on `main`, running
locally (Workers, D1 and R2 emulation). The production D1 database
(`suzaire`, migrations applied) and the R2 bucket (`suzaire-docs`) exist on the
account, the Worker `suzaire` exists (a preview version is served at `https://preview-suzaire.vincentdh.workers.dev`; nothing is deployed live)
and its secrets are set; nothing is deployed yet. Step 8 is in progress.**
`docs/plan-multi-agent.md` says how the work was split between agents;
`docs/contract.md` is the data-layer contract.

| Step | Status |
| ---- | ------ |
| 1. Cloudflare setup | done |
| 2. Data layer | done |
| 3. i18n | done |
| 4. MCP over HTTP | done |
| 5. Better Auth (web) | done |
| 6. MCP OAuth | done locally, claude.ai connector not tested |
| 7. Documents | done (one cover letter per offer, PDF/ODT/DOCX, 10 MB) |
| 8. Public launch | in progress: preview only, no live yet |

## Decisions

- **Hosting**: Cloudflare Workers, deployed with OpenNext. No trial deploys:
  adapt to Workers limits only if we hit one.
- **Database**: Cloudflare D1 (SQLite). Local development uses `wrangler dev`
  with emulated D1 and R2; there is no standalone Node mode.
- **Data layer**: Drizzle (native D1 support, Better Auth adapter).
- **Documents**: Cloudflare R2 (S3-compatible). Far off.
- **Auth**: Better Auth, single source of identity for the web UI and the MCP.
- **MCP**: HTTP (Streamable HTTP) only. The stdio server is dropped, but only
  once the HTTP route works.
- **Export**: the Markdown export is removed.
- **Statuses**: fixed for now (not configurable per user).
- **Language**: all code, identifiers, comments and MCP tool descriptions are
  in English. Every displayed string goes through i18next (spec to come).
- **Addresses**: preview `https://preview-suzaire.vincentdh.workers.dev`, a
  non-deployed Worker version under the alias `preview`
  (`bun run upload:preview`, which passes `BETTER_AUTH_URL` on the command
  line); live `https://suzaire.egvh.ca` (not live yet), the value of
  `BETTER_AUTH_URL` in `wrangler.jsonc`, used by `deploy`.
- **Commercial use**: Workers' free plan allows it; revisit costs when needed.

## Steps

### 1. Cloudflare setup

**Status: done.** Verified on a Worker with `wrangler dev` against local D1; no deploy.

- Add OpenNext, `wrangler.jsonc`, bindings `DB` (D1) and `DOCS` (R2).
- Done when: the current app runs on a Worker against D1 (private).

### 2. Data layer

**Status: done.** Isolation tests (`bun run test`) and `scripts/migrate-to-d1.ts` included; contract in `docs/contract.md`.

- Drizzle schema and versioned migrations (v0-mvp has none: the schema is
  created as is with `CREATE TABLE IF NOT EXISTS`).
- `lib/offers.ts` becomes async; every function takes a context
  `{ db, userId, actor }`. No `getDb()` singleton, no global `setActor`.
- `user_id` on `offers`; a default user for local development.
- Status codes are already English (`new`, `sent`, …); their labels and
  hints move from `lib/constants.ts` to translation files.
- Structured history events (`kind`, `from`, `to`, …) instead of rendered
  English text such as `"New → Sent"` or `"Blocker: …"`
  (`addEvent` in `lib/offers.ts`); the migration converts existing events.
- Library errors are codes (`offer_not_found`, …), translated by the UI.
- Migration script from the current SQLite database to D1.
- Isolation tests: a user never sees another user's offers.

### 3. i18n

**Status: done.** `en` and `fr`, `lang` cookie then `Accept-Language`, no URL prefix; `bun run i18n:check` checks that both languages have the same keys.

- i18next (spec decided: `en` and `fr`, `en` fallback, cookie then `Accept-Language`, per-request server instance, namespaces `common`, `offers`, `statuses`, `errors`, `history`).
- Extract every UI string; dates and amounts formatted with `Intl` using the
  active locale.

### 4. MCP over HTTP

**Status: done.** `/mcp` route tested over HTTP, stdio server removed, `.mcp.json` points to `http://localhost:3000/mcp`.

- `registerTools(server, ctx)`: a single definition of the tools.
- Streamable HTTP route in the app; open on localhost only until step 6.
- Tool descriptions in English.
- Then remove the stdio server and point the workspace `.mcp.json` to the HTTP URL.

### 5. Better Auth (web)

**Status: done.** Email and password plus optional GitHub, `proxy.ts` and a session check in `getCtx()`; `scripts/claim-local.ts` gives the `local` user's data to an account. GitHub sign-in not tested against real GitHub.

- Tables in D1 through Drizzle; one instance per request (bindings are
  per-request on Workers).
- Email sign-in plus one social provider to start.
- The local default user becomes a real account that owns the existing data.

### 6. MCP OAuth

**Status: done locally; the claude.ai connector is not tested** (needs a public
URL, so it waits for the deployment in step 8).

`@better-auth/mcp` (`mcp()`, built on `@better-auth/oauth-provider`; the old
`mcp`/`oidcProvider` plugins of `better-auth` are gone) with the `jwt`
plugin: open dynamic client registration, code + PKCE (S256), consent page,
JWT access tokens bound to `<BETTER_AUTH_URL>/mcp`, refresh with strict
rotation. Discovery routes under `app/.well-known/`. Tests:
`tests/oauth.test.ts` (flow, 401, tampered/expired/ID tokens, isolation);
checked by hand on `next dev` and on the built Worker (`wrangler dev`).
Open for step 8: client registration is open to anyone (consent is the
guard; consider CIMD or pruning unused clients), rate limiting in memory.

- Better Auth as the authorization server (dynamic client registration,
  PKCE); check the current plugin when we get there.
- `/.well-known/oauth-protected-resource`; `401` with `WWW-Authenticate` on
  `/mcp`.
- Done when: claude.ai connects to the remote MCP as a connector.

### 7. Documents

**Status: done.** Tested on local R2 emulation; the real bucket `suzaire-docs` now exists, not yet exercised online.
Decision: we only store documents, we do not generate them. One cover letter
per application, PDF, ODT or DOCX, 10 MB at most.

- `documents` table (D1, own migration) for metadata, content in R2 (binding
  `DOCS`, bucket `suzaire-docs`, local emulation only). Uploads and downloads
  go through the Worker (no S3 presigned URLs: no account keys).
- `lib/documents.ts` (validation by extension and content, R2 and D1 ordering
  described at the top of the file), `lib/signed-url.ts` (HMAC, 10 minutes),
  endpoints `/api/offers/[id]/cover-letter` (session) and `.../signed` (token).
- MCP tools `get_cover_letter`, `request_cover_letter_upload`,
  `delete_cover_letter`; UI in the details and edit dialogs; history events
  `letter_added`, `letter_replaced`, `letter_removed`.
- **Before deploying:** enable R2 on the Cloudflare account, create the bucket
  `suzaire-docs` (`wrangler r2 bucket create suzaire-docs`) and keep
  `BETTER_AUTH_SECRET` set (it derives the signing key).
- Checked on `wrangler dev` with the built Worker: session upload, replace,
  download, delete, signed upload and download. The MCP tools themselves are
  tested in memory; the OAuth-authenticated `/mcp` call and the UI in a browser
  were not exercised against R2.
- Not done: résumé and other document kinds (`kind` is ready for them),
  orphan sweep for a failed delete of a replaced object (see `lib/documents.ts`).

### 8. Public launch

**Status: code ready for a preview; not deployed.** First deployment is a
preview version at `https://preview-suzaire.vincentdh.workers.dev`, not a real launch.

Ready (2026-11-29):

- Account deletion (Law 25): `lib/account.ts` (`deleteAccountData`: R2
  objects first, then every row of the user in one D1 batch; idempotent),
  run as Better Auth's `deleteUser.beforeDelete`. Password re-check, or a
  session younger than 5 minutes (`SESSION_FRESH_AGE`) for GitHub-only
  accounts. UI: `/account` (header icon), dialog with email confirmation;
  then `/sign-in?deleted=1`. Tests: `tests/account.test.ts`.
- Privacy policy `/privacy` (public, en and fr), drafted from what the code
  does, with highlighted placeholders and a draft banner;
  `docs/privacy-todo.md` lists the placeholders and the Law 25 points for a
  lawyer. Linked from the sign-in page, the footer and the account page.
- Sign-up gate: replaced (2026-11-30) by single-use sign-up codes in the table
  `signup_codes` (migration 0006, `lib/signup-codes.ts`, tests in
  `tests/account.test.ts`); sign-up is open but needs a code, email or GitHub.
  Codes are inserted by hand (README "Sign-up codes"). Not yet applied to the
  remote D1 nor uploaded to the preview.
  README: "Deploying the preview" (migrations, deploy versus upload, GitHub
  callback, owner account procedure, local data).
- Checked: typecheck, lint, tests, i18n check, OpenNext build, and on
  `wrangler dev` (built Worker, local D1 and R2): sign-up, upload of a cover
  letter, wrong then right password, every row and the R2 object erased,
  neutral message; sign-up refused without a code; `/privacy`
  public in both languages.

Remaining:

- Deploy: `bun run db:migrate:remote`, then `bun run deploy`; GitHub OAuth
  App callback; create the owner account (README procedure).
- Fill the privacy placeholders (`docs/privacy-todo.md`), remove the draft
  banner, have the Law 25 points reviewed. Data export (portability) is not
  built.
- Test the claude.ai connector against the deployed URL (step 6).
- Not verified: GitHub sign-in and the GitHub-only deletion path (fresh
  session, "Sign in again with GitHub") against real GitHub; deletion on the
  real D1 and R2.
- Local data cannot be moved to the deployed app (no remote import).

## Review follow-ups (final review of waves 0 to 2)

Fixed (2026-11-29): offer field validation (`http(s)` urls, `YYYY-MM-DD` dates, enums, length), LIKE escaping, stale docs.
Fixed (2026-11-29, second pass): custom `offers` scope required by `/mcp`
(403 `insufficient_scope`, shown at consent, granted by default), atomic
writes (D1 `batch()`), per-user time zone (`user.time_zone`, from the browser
at sign-up), rate limiting in D1 (`rate_limit`, registration 10/hour per IP).
Open, before step 8 (public launch):

- Open dynamic client registration: now rate limited, but still open to
  anyone; restrict it (or move to Client ID Metadata Documents) and prune
  unused clients.
- `scripts/migrate-to-d1.ts` assumes a single-user target (counts every user's
  offers, explicit ids can collide).
- No UI to change one's time zone (set once at sign-up; GitHub sign-ups get
  `America/Toronto`).
- Not verified: claude.ai connector, GitHub sign-in inside the OAuth flow,
  deployed Worker behaviour (cookies `Secure`, rate limiting keyed by
  `cf-connecting-ip`; under `next dev` there is no such header, so all
  clients share one bucket per path).

## Before going live

- **Separate preview and live environments.** Preview and live now share one
  Worker's D1 database, R2 bucket and secrets (a preview writes to live data).
  Use wrangler environments: the top level is the live Worker `suzaire`
  (`https://suzaire.egvh.ca`), `env.preview` is a separate Worker
  `suzaire-preview` (`https://preview.suzaire.egvh.ca`), each with its own
  `BETTER_AUTH_URL`, D1 database, R2 bucket, secrets (`BETTER_AUTH_SECRET`,
  GitHub OAuth) and custom domain. Bindings are not inherited between
  environments: redeclare them. Migrations are applied to each database.
  Non-secret variables stay in `wrangler.jsonc` (a deploy overwrites those set
  in the dashboard); only secrets live in the dashboard.

## Open questions

- Documents: decided, store only (step 7).
