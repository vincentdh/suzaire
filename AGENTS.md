<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Suzaire: job offer tracker

Suzaire stands for *Simple Ultra-Zen Application & Interview Record Explorer*
(French: *Suivi Ultra-Zen des Annonces, Inscriptions et Recherches d'Emploi*).
The MCP server key is `suzaire`, the variables are `SUZAIRE_*` and the database
is the local Cloudflare D1 emulation in `.wrangler/state` (`SUZAIRE_DB` overrides the file for scripts). 

An app to track job offers and applications: offers spotted, evaluated,
kept, rejected, applications sent, and what came of them. It is a human-AI
project: the user works through the web UI, and AI agents work through the MCP
server.

The app usually lives inside the user's job-search workspace (the parent
directory, `../`), which may have its own git repository that ignores
this app's folder. This project has its own git repository.

## Tech stack

- Next.js 16 (App Router, Turbopack) and React 19, created with
  `bunx --bun shadcn@latest init --preset b1ZhhoZIO --template next`.
- shadcn/ui, style `base-lyra`, built on **Base UI** (`@base-ui/react`), not
  Radix: no `asChild`, use the `render` prop instead. Read the component in
  `components/ui/` before using it. Add a component with
  `bunx --bun shadcn@latest add <name>`.
- Bun as the package manager (`bun install`, `bun run dev`).
- Node 24 runs the server code.
- Cloudflare Workers through OpenNext (`@opennextjs/cloudflare`), database
  Cloudflare D1 (SQLite) through Drizzle. `next dev` gets the `DB` binding from
  local emulation (`initOpenNextCloudflareForDev`, state in `.wrangler/`).
  There is no standalone Node mode for the web app. Production (`wrangler.jsonc` top level, `bun run deploy`, not live yet) and Preview (`previews` block, `bun run deploy:preview`) are separate: own D1, R2, variables and secrets (README, "Production and Preview").
- MCP server over **Streamable HTTP** (`app/mcp/route.ts`, stateless, OAuth
  2.1 bearer tokens from our own Better Auth server), with
  `@modelcontextprotocol/sdk`. It needs the
  web app running (`bun run dev`, port 3000).

## Structure

- `lib/schema.ts`: Drizzle schema; migrations in `drizzle/` (`bun run
  db:generate`, then `bun run db:migrate` for the local D1).
- `lib/context.ts`: the `Ctx` (`db`, `userId`, `actor`, `timeZone`) every
  library function takes. `lib/request-context.ts` builds it in the web app,
  `lib/node-db.ts` (Node only: scripts) over `node:sqlite`.
  `lib/errors.ts`: error codes. The contract is in `docs/contract.md`.
- `lib/constants.ts`: statuses, work modes, languages and types. No server
  dependency: with `lib/status-colors.ts` and `lib/format.ts`, the only `lib/`
  modules client components may import (`lib/offers.ts` loads Drizzle).
- `lib/context.ts` also carries the optional `ctx.docs` (R2 bucket); `deleteOffer` and the document functions
  throw `storage_unavailable` without it when a file exists.
- `lib/offers.ts`: every operation on offers, async, `ctx` first. **Shared code** between Next.js
  and the MCP server: no `@/` alias, relative imports with the `.ts` extension,
  no non-erasable TypeScript syntax (`enum`, `namespace`, parameter
  properties).
- `lib/status-colors.ts`: one color per status, for card and chip borders.
- `app/`: the UI (tabs, filters, cards) and the Server Actions.
- `components/`: `offer-card.tsx` (card, next-step buttons, context menu),
  `offer-details.tsx` (read-only details dialog), `offer-dialog.tsx` (add and
  edit form), `offer-history.tsx`, `filter-tabs.tsx`, `toolbar.tsx`.
- `mcp/tools.ts`: `registerTools(server, ctx, { signing })`, the single definition of the MCP
  tools (shared code, same rules as `lib/offers.ts`).
- `lib/documents.ts`: the cover letter (one per offer; PDF, ODT, DOCX; 10 MB):
  validation by extension and content (magic bytes, ZIP entries), put / get /
  delete over R2 (`ctx.docs`, binding `DOCS`) and the `documents` table.
  `lib/signed-url.ts`: HMAC tokens (user, offer, action, 10 minutes, key
  derived from `BETTER_AUTH_SECRET`). `lib/document-http.ts`: shared HTTP
  responses. Routes: `app/api/offers/[id]/cover-letter` (session; PUT takes the
  raw file and `?filename=`) and `.../signed` (token, no cookie). Both are
  outside `proxy.ts`. UI: `components/cover-letter.tsx` (details and edit dialogs).
- `mcp/handler.ts`: `handleMcpRequest(request, { auth, db, baseURL })`, the
  `/mcp` endpoint as an OAuth protected resource (shared code). `requireMcpAuth`
  (`@better-auth/mcp`) checks the bearer token (signature against the local
  JWKS, issuer, audience = `<BETTER_AUTH_URL>/mcp`, expiry, `azp`), then
  `checkAccessToken` the type (`at+jwt`) and that the user exists. The token
  must carry the custom scope `offers` (`OFFERS_SCOPE`, granted by default to
  registered clients): without it, `403 insufficient_scope`. The token's
  `sub` becomes `ctx.userId`, `actor: "ai"`. No token: `401` with
  `WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp"`.
  A browser `Origin` other than `BETTER_AUTH_URL`'s: `403` (replaces the old
  localhost-only check).
- `app/mcp/route.ts`: the Streamable HTTP MCP endpoint (`/mcp`), a thin
  wrapper over `mcp/handler.ts` with the `DB` binding.
- `lib/auth-config.ts`: `createAuth(settings)`, the Better Auth configuration
  (no Next.js dependency, so tests build it over node:sqlite): email and
  password, GitHub when configured, the `jwt` plugin (access-token signing
  keys; its `/token` route is disabled) and `mcp()` from `@better-auth/mcp`
  (the OAuth 2.1 authorization server: open dynamic client registration,
  authorization code + PKCE, refresh tokens, consent at `/consent`, login at
  `/sign-in`, no `client_credentials`). Rate limiting is stored in the
  database (`rate_limit` table, shared by every Worker), keyed by
  `cf-connecting-ip` and path; client registration is limited to 10 per hour
  per IP. `publicOrigin`, `issuerUrl`,
  `mcpResourceUrl`: everything comes from `BETTER_AUTH_URL`, never the Host
  header. Tables in `lib/oauth-schema.ts` (own migration).
- `lib/auth.ts`: `makeAuth(env)` / `getAuth()`, built per request on the
  Worker (adds `nextCookies()`): new accounts need a single-use code from the `signup_codes` table (`lib/signup-codes.ts`: columns `code`, `valid_from`, `valid_until` (not null), `used_on`, `used_by` → `user.id`; no UI, inserted by hand, see README). The sign-in page puts it in the `suzaire_signup_code` cookie; `POST /api/auth/signup-code/check` validates it before (nothing used); `user.create.before` validates again; `user.create.after` claims it atomically (`used_on` and `used_by` together; the loser of a race has its user deleted).
  Secrets in `.dev.vars` (see `.dev.vars.example`, typed in `env.d.ts`).
  Tables in `lib/auth-schema.ts` (own migration). `lib/auth-client.ts`:
  browser client, with `oauthProviderClient()` so the sign-in and consent
  pages send the signed OAuth request (`oauth_query`) back.
- `app/.well-known/`: OAuth discovery for MCP clients, outside `/api/auth`:
  `oauth-protected-resource` and `oauth-protected-resource/mcp` (RFC 9728,
  answered by the `mcp()` plugin), `oauth-authorization-server/api/auth`
  (RFC 8414) and `openid-configuration/api/auth`. The issuer is
  `<BETTER_AUTH_URL>/api/auth`.
- `app/consent/page.tsx` + `components/consent-form.tsx`: OAuth consent
  (client name, redirect host, scopes; Allow / Deny). A signed-out user is
  sent to `/sign-in` with the signed request. `next.config.ts` forbids framing
  `/sign-in` and `/consent`.
- `proxy.ts`: optimistic redirect to `/sign-in` without a session cookie
  (auth routes, `/sign-in`, `/consent`, `/mcp` and `/.well-known` are left
  out). The real check is
  `getCtx()`, which validates the session and redirects; Server Actions let
  that redirect through (`unstable_rethrow`).
- `app/api/auth/[...all]/route.ts`: Better Auth handler. `app/sign-in/`,
  `components/sign-in-form.tsx`, `components/sign-out-button.tsx` (header).
  In an OAuth flow (`sig` in the URL), sign-in answers with the next step
  (consent or the client's redirect URI) and the auth client follows it.
- `scripts/claim-local.ts`: `node scripts/claim-local.ts <email>` gives the
  offers of the former local user (`user_id = 'local'`) to that account.
  Command line only, so another sign-up cannot claim them.
- `lib/i18n/`: `settings.ts` (locales, resources, `createI18n(lng)`, Accept-Language negotiation; client-safe), `server.ts` (`getLocale()` from the `lang` cookie then `Accept-Language`, `getI18n()`: a fresh i18next instance per request, no global state), `errors.ts` (`translateError` by code). `components/i18n-provider.tsx` gives client components `useTranslation`; `components/language-switcher.tsx` sets the cookie. `locales/{lng}/{common,offers,statuses,errors,history}.json`; `STATUSES` labels in `lib/constants.ts` stay English for the MCP server only.
- `scripts/seed.ts`: initial import from `data/seed.json`
  (`node scripts/seed.ts`; refuses to overwrite a non-empty database without
  `--force`).
- `data/`: the SQLite database and the seed. Neither is versioned: they hold
  the user's own data.

## Data model

Table `offers`: `id`, `employer`, `title`, `url`, `source`, `language`
(`fr`, `en`), `location`, `work_mode` (`remote`, `hybrid`, `onsite`),
`job_type`, `salary_min`, `salary_max` (dollars per year), `status`,
`seen_at`, `updated_at`, `folder`, `notes`, `blocker`, `sent_at`, plus `user_id` (owner, never exposed in `Offer`).

`folder`: free text naming the workspace folder that holds the files for this
application (cover letter, résumé), if any.

`blocker`: the task that keeps the offer from moving forward (e.g. "Video
application to record"), independent of the status. `null` or empty: nothing
blocks. Setting and lifting a blocker are logged in the history. The UI shows
it as an amber banner on the card, with a "Blocked" filter.

`sent_at`: date the application was sent. Moving an offer to `sent` without
a date sets it to today. The form shows "Sent on" only for the statuses of a
sent application (`SENT_STATUSES`: `sent`, `no_response`, `interview`,
`declined`, `offer`). A `ready` card has a "Sent!" button that moves the
offer to `sent` with today's date.

Table `offer_events`: the history of each offer, with `offer_id`, `at`, `kind`,
`data` (JSON payload, structured: see `docs/contract.md`), `actor`. `actor` is `ai`
for everything the MCP server writes (`actor: "ai"` in the MCP route), `human` for
the web UI, and `null` for events older than this field. The history shows an
"AI" badge on `ai` events.

Dates are ISO (`YYYY-MM-DD`, or date and time for events), in local time.

### Statuses

| Code             | Label            | Meaning                                                   |
| ---------------- | ---------------- | --------------------------------------------------------- |
| `new`            | New              | Spotted, not read in detail yet (default status)          |
| `to_review`      | To review        | Read in detail, meets the criteria; the user decides      |
| `to_apply`       | To apply         | The user wants to apply; cover letter and résumé to write |
| `ready`          | Ready            | Cover letter and résumé ready, application not sent yet   |
| `sent`           | Sent             | Application sent                                          |
| `no_response`    | No response      | Sent or started, no answer                                |
| `interview`      | Interview        | Contact or interview obtained                             |
| `declined`       | Declined         | Explicit rejection from the employer                      |
| `offer`          | Offer received   | Job offer received                                        |
| `rejected_ai`    | Rejected (AI)    | Rejected by an AI agent: does not meet the criteria       |
| `rejected_human` | Rejected (human) | Rejected by the user                                      |

### Rules for agents

- Before adding an offer, check with `list_offers` that it does not exist yet.
- Offer spotted but not read: `new`.
- Offer read that meets the non-negotiable criteria of the user's profile:
  `to_review`.
- Offer read that does not meet them: `rejected_ai`, with the reason in the
  notes.
- Never set `to_apply` or `rejected_human` on your own initiative: that is the
  user's decision.
- A task keeps the offer from moving forward (video, portfolio, question to
  clarify): put it in `blocker`. Check the history and the current status
  first, so as not to block an offer that is already settled.

## UI

- **Two tabs**: job offers (`new`, `to_review`, `rejected_ai`,
  `rejected_human`: `OFFER_STATUSES`) and applications (`to_apply`, `ready`,
  `sent`, `no_response`, `interview`, `offer`, `declined`:
  `APPLICATION_STATUSES`). This is presentation only: there is one table.
  Applications is the default tab; `?tab=offers` opens the other one.
- **Filter chips**: each tab has "All", then one chip per status;
  Applications also has "Blocked" (applications with a `blocker`). Chips
  combine: `?status=to_apply,ready,blocked`. The search, the sort and the
  two buttons sit above the tabs, since they do not depend on them.
- **Colors** (`lib/status-colors.ts`), on card and chip borders: blue (To review,
  To apply), green (New, Ready), pink (Sent), red (rejections, No response,
  Declined), lime (Interview, Offer received, with a tinted background).
  Hovering a card shows a discreet glow of its status color. The status is
  also given as screen-reader-only text, since the color alone carries it.
- **Card layout rule: the footer holds actions only** (next-step buttons),
  never information. It is absent when the status has no next step.
  Information goes in the header or the body, and the full details in the
  details dialog.
- **Next steps** (`NEXT` in `components/offer-card.tsx`): Reject (to
  `rejected_human`) asks for a required reason; Declined (by the employer), an
  optional one. The reason is added to the history ("Reason: …").
- **Details**: clicking the card body (or the employer's name, from the
  keyboard) opens a read-only dialog with every field, the notes and the
  history. Its footer has "Edit" (opens the edit form) and "View offer"
  (primary button).
- **Context menu** (right-click on a card): "View offer".

## MCP tools

The server is registered in `.mcp.json` (here, and in the parent workspace's
`.mcp.json` if it has one) as `http://localhost:3000/mcp`. The web app must be
running, and the client must be authenticated (OAuth: Claude Code's `/mcp`,
then "Authenticate"; it signs in as a user, and the tools act on that user's
offers only).

- `list_offers`: list offers, filtered by status, text or blocker (`blocked`).
- `get_offer`: one offer with its history.
- `add_offer`: add an offer.
- `update_offer`: change an offer's fields, including its status.
- `add_note`: add a note to an offer's history.
- `get_cover_letter`: metadata of an offer's cover letter and a signed download URL (10 minutes).
- `request_cover_letter_upload`: a signed PUT URL (raw file body; PDF, ODT or DOCX, 10 MB) that replaces the letter.
- `delete_cover_letter`: remove the letter.

## Known pitfalls

- Dates and times use `ctx.timeZone`, not the server's clock: a Worker runs
  in UTC. It is the user's `timeZone` (Better Auth additional field, column
  `user.time_zone`): the browser's zone, sent by the sign-up form and checked
  by `canonicalTimeZone` (`lib/context.ts`); missing or invalid, it falls back
  to `America/Toronto` (GitHub sign-ups too). `getCtx()` and the MCP handler
  read it. No UI to change it yet.
- The local D1 lives in `.wrangler/state`. Restart the dev server after a
  schema change, then run `bun run db:migrate`. The old `data/suzaire.db` is
  not read any more (track 1d imports it).
- D1 has no interactive transactions: an offer write and its events go into
  one `db.batch()` (atomic). Keep it that way for any new write; `createOffer`
  links its event with `last_insert_rowid()` inside the batch.
- Sessions that already have the MCP server open must reconnect it to see new
  tools or fields.
- MCP access tokens are JWTs bound to `<BETTER_AUTH_URL>/mcp`: the URL the
  client uses must have the same origin as `BETTER_AUTH_URL` (`localhost` and
  `127.0.0.1` differ). Changing `BETTER_AUTH_URL` invalidates existing tokens.
  Tokens last one hour and cannot be revoked before then (refresh tokens can).
- Better Auth answers a `fetch` (`sec-fetch-mode: cors`, which Node's fetch
  always sends) with `{ redirect, url }` instead of a 302: scripts must read
  the URL from the body.

## Guidelines

- UI strings go through i18next (`en` and `fr`, `en` fallback): never hard-code displayed text; add the key to both `locales/{en,fr}/*.json` and run `bun run i18n:check`. MCP descriptions stay in English. History events are stored as `kind` + `data` and rendered through `history` keys. Dates and amounts use `Intl` with the active locale. French is Québec French (offre, candidature, courriel).
- Web UI and MCP behind Better Auth (`DEFAULT_USER_ID` remains for scripts only). Schema changes
  go through Drizzle migrations.
- The roadmap is `docs/plan.md` (source of truth, keep it up to date) and
  `docs/plan-multi-agent.md` (how to run it with parallel agents).
- Run `bun run typecheck` and `bun run lint` before calling a change done.
