# Suzaire: product plan

Roadmap for turning Suzaire from a local, single-user MVP into a hosted,
multi-user product.

**Progress (2026-11-29): steps 1 to 6 are done and merged on `main`, running
locally (Workers and D1 emulation, no deploy yet). Steps 7 and 8 are not
started.** The review follow-ups below must be settled before step 8.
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
| 7. Documents | not started |
| 8. Public launch | not started |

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

### 7. Documents (later)

- `documents` table in D1 for metadata, content in R2, presigned URLs for
  upload and download.
- MCP tools to read and write an offer's documents.
- Open question: store documents produced elsewhere, or generate them? The
  current `.odt` → LibreOffice → PDF workflow cannot run on a Worker.

### 8. Public launch (later)

- Public deployment, privacy policy and account deletion (Québec Law 25).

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

## Open questions

- Documents: store or generate (before step 7).
