# Suzaire: product plan (draft)

Draft roadmap for turning Suzaire from a local,
single-user MVP into a hosted, multi-user product. Nothing here is coded yet.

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

**Status: done (wave 0).** Verified on a Worker with `wrangler dev` against local D1; no deploy.

- Add OpenNext, `wrangler.jsonc`, bindings `DB` (D1) and `DOCS` (R2).
- Done when: the current app runs on a Worker against D1 (private).

### 2. Data layer

**Status: done (wave 0 and track 1d): isolation tests (`bun run test`) and `scripts/migrate-to-d1.ts`; contract in `docs/contract.md`.**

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

**Status: done (track 1a, branch `claude/track-1a-i18n-f3d05a`).** `en`/`fr`, `lang` cookie then `Accept-Language`, no URL prefix; `bun run i18n:check` checks keys.

- i18next, per the upcoming spec.
- Extract every UI string; dates and amounts formatted with `Intl` using the
  active locale.

### 4. MCP over HTTP

- `registerTools(server, ctx)`: a single definition of the tools.
- Streamable HTTP route in the app; open on localhost only until step 6.
- Tool descriptions in English.
- Then remove the stdio server and point the workspace `.mcp.json` to the HTTP URL.
- Status: done on branch track-1b (HTTP route tested with curl, OpenNext build OK, stdio server removed, `.mcp.json` points to `http://localhost:3000/mcp`).

### 5. Better Auth (web)

Status: done (track 1c): email/password + optional GitHub, `proxy.ts` + session check in `getCtx()`, `scripts/claim-local.ts` gives `local` data to an account.

- Tables in D1 through Drizzle; one instance per request (bindings are
  per-request on Workers).
- Email sign-in plus one social provider to start.
- The local default user becomes a real account that owns the existing data.

### 6. MCP OAuth

- Better Auth as the authorization server (dynamic client registration,
  PKCE); check the current plugin when we get there.
- `/.well-known/oauth-protected-resource`; `401` with `WWW-Authenticate` on
  `/mcp`.
- Done when: claude.ai connects to the remote MCP as a connector.
- **Status (2026-11-29, branch `claude/wave-2-mcp-oauth-bfe422`)**: done
  locally, claude.ai not tested (needs a public URL, step 8 deployment).
  `@better-auth/mcp` (`mcp()`, built on `@better-auth/oauth-provider`; the old
  `mcp`/`oidcProvider` plugins of `better-auth` are gone) with the `jwt`
  plugin: open dynamic client registration, code + PKCE (S256), consent page,
  JWT access tokens bound to `<BETTER_AUTH_URL>/mcp`, refresh with strict
  rotation. Discovery routes under `app/.well-known/`. Tests:
  `tests/oauth.test.ts` (flow, 401, tampered/expired/ID tokens, isolation);
  checked by hand on `next dev` and on the built Worker (`wrangler dev`).
  Open for step 8: client registration is open to anyone (consent is the
  guard; consider CIMD or pruning unused clients), rate limiting in memory.

### 7. Documents (later)

- `documents` table in D1 for metadata, content in R2, presigned URLs for
  upload and download.
- MCP tools to read and write an offer's documents.
- Open question: store documents produced elsewhere, or generate them? The
  current `.odt` → LibreOffice → PDF workflow cannot run on a Worker.

### 8. Public launch (later)

- Public deployment, privacy policy and account deletion (Québec Law 25).

## Review follow-ups (final review of waves 0 to 2)

Fixed: offer field validation (`http(s)` urls, `YYYY-MM-DD` dates, enums, length), LIKE escaping, stale docs.
Open, before step 8 (public launch):

- MCP tokens carry no offer-specific scope: any valid token has full access to
  the user's offers. Add a custom scope required by `/mcp` and shown at consent.
- Open dynamic client registration: restrict it, prune unused clients, and use
  a rate limit store shared across Workers (D1 or KV) instead of memory.
- Writes are not atomic (offer, then its events): use D1 `batch()`.
- `scripts/migrate-to-d1.ts` assumes a single-user target (counts every user's
  offers, explicit ids can collide).
- Per-user time zone (today `DEFAULT_TIME_ZONE` for everyone).
- Not verified: claude.ai connector, GitHub sign-in inside the OAuth flow,
  deployed Worker behaviour (cookies `Secure`, rate limiting).

## Open questions

- i18next spec (pending).
- Documents: store or generate (before step 7).
