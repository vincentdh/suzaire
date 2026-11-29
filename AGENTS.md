<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Suzaire: job offer tracker

Suzaire stands for *Simple Ultra-Zen Application & Interview Record Explorer*
(French: *Suivi Ultra-Zen des Annonces, Inscriptions et Recherches d'Emploi*).
The MCP server key is `suzaire`, the variables are `SUZAIRE_*` and the database
is `data/suzaire.db`. 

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
  There is no standalone Node mode for the web app. No deploy yet.
- MCP server over **Streamable HTTP** (`app/mcp/route.ts`, stateless, open on
  localhost only until step 6), with `@modelcontextprotocol/sdk`. It needs the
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
- `lib/offers.ts`: every operation on offers, async, `ctx` first. **Shared code** between Next.js
  and the MCP server: no `@/` alias, relative imports with the `.ts` extension,
  no non-erasable TypeScript syntax (`enum`, `namespace`, parameter
  properties).
- `lib/status-colors.ts`: one color per status, for card and chip borders.
- `app/`: the UI (tabs, filters, cards) and the Server Actions.
- `components/`: `offer-card.tsx` (card, next-step buttons, context menu),
  `offer-details.tsx` (read-only details dialog), `offer-dialog.tsx` (add and
  edit form), `offer-history.tsx`, `filter-tabs.tsx`, `toolbar.tsx`.
- `mcp/tools.ts`: `registerTools(server, ctx)`, the single definition of the MCP
  tools (shared code, same rules as `lib/offers.ts`).
- `app/mcp/route.ts`: the Streamable HTTP MCP endpoint (`/mcp`); builds the
  `Ctx` per request with `actor: "ai"`; 403 unless Host/Origin are localhost.
- `lib/auth.ts`: Better Auth, built per request (`getAuth()`, `makeAuth(env)`):
  email and password, GitHub when `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET`
  are set, new accounts only when `ALLOW_SIGNUP=true`. Secrets in `.dev.vars`
  (see `.dev.vars.example`, typed in `env.d.ts`). Tables in
  `lib/auth-schema.ts` (own migration). `lib/auth-client.ts`: browser client.
- `proxy.ts`: optimistic redirect to `/sign-in` without a session cookie
  (auth routes, `/sign-in` and the MCP routes are left out). The real check is
  `getCtx()`, which validates the session and redirects; Server Actions let
  that redirect through (`unstable_rethrow`).
- `app/api/auth/[...all]/route.ts`: Better Auth handler. `app/sign-in/`,
  `components/sign-in-form.tsx`, `components/sign-out-button.tsx` (header).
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
running.

- `list_offers`: list offers, filtered by status, text or blocker (`blocked`).
- `get_offer`: one offer with its history.
- `add_offer`: add an offer.
- `update_offer`: change an offer's fields, including its status.
- `add_note`: add a note to an offer's history.

## Known pitfalls

- Dates and times use `ctx.timeZone` (default `America/Toronto`), not the
  server's clock: a Worker runs in UTC.
- The local D1 lives in `.wrangler/state`. Restart the dev server after a
  schema change, then run `bun run db:migrate`. The old `data/suzaire.db` is
  not read any more (track 1d imports it).
- D1 has no interactive transactions: an offer write and its events are
  separate statements.
- Sessions that already have the MCP server open must reconnect it to see new
  tools or fields.

## Guidelines

- UI strings go through i18next (`en` and `fr`, `en` fallback): never hard-code displayed text; add the key to both `locales/{en,fr}/*.json` and run `bun run i18n:check`. MCP descriptions stay in English. History events are stored as `kind` + `data` and rendered through `history` keys. Dates and amounts use `Intl` with the active locale. French is Québec French (offre, candidature, courriel).
- Web UI behind Better Auth (`DEFAULT_USER_ID` remains for the MCP route and scripts). Schema changes
  go through Drizzle migrations.
- The roadmap is `docs/plan.md` (source of truth, keep it up to date) and
  `docs/plan-multi-agent.md` (how to run it with parallel agents).
- Run `bun run typecheck` and `bun run lint` before calling a change done.
