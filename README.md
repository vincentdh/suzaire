# Suzaire

_Simple Ultra-Zen Application & Interview Record Explorer_
(in French: _Suivi Ultra-Zen des Annonces, Inscriptions et Recherches d'Emploi_).

A job tracker shared by a human and AI agents. You follow job offers and
applications in a web UI; AI agents read and update the same data through an
MCP server: they log new offers, sort them against your criteria, flag what
blocks an application, and keep notes. Every change is kept in a history, and
changes made by an agent are marked "AI".

## Features

- **Two tabs**: job offers (new, to review, rejected) and applications (to
  apply, ready, sent, no response, interview, offer received, declined).
- **Filters** by status, combinable, plus a "Blocked" filter for applications
  waiting on a task (a video to record, a question to clarify…).
- **Cards** colored by status, with the next possible steps as buttons:
  accept, reject (with a reason), ready, sent (records the date), interview…
- **Details dialog** with every field, the notes and the full history; edit
  form; right-click menu to open the job posting.
- **Search** by employer, title, notes, location or `#id`; sort by update,
  date seen, salary or employer.
- **MCP server** (HTTP) with tools to list, read, add and update offers and add
  notes.
- **Account page** with "Delete my account" (erases everything at once) and a
  public privacy policy at `/privacy` (draft: see `docs/privacy-todo.md`).

## Stack

- [Next.js](https://nextjs.org) 16 (App Router) and React 19
- [shadcn/ui](https://ui.shadcn.com) on [Base UI](https://base-ui.com)
- Cloudflare Workers (OpenNext) and D1 (SQLite) through Drizzle, R2 for cover letters; local emulation, preview at `https://preview-suzaire.vincentdh.workers.dev`
- [Model Context Protocol](https://modelcontextprotocol.io) TypeScript SDK
- [Bun](https://bun.sh) as the package manager; Node 24 or later to run it

## Getting started

```bash
bun install
cp .dev.vars.example .dev.vars   # then set BETTER_AUTH_SECRET (openssl rand -base64 32)
bun run db:migrate   # create the local D1 database
bun run dev
```

Open <http://localhost:3000> and create your account (sign-up needs a code:
see "Sign-up codes"). GitHub
sign-in appears when `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are set.
The database is the local D1 emulation kept in `.wrangler/state`.

Offers from before accounts belong to the `local` user (the seed script still
writes there). Give them to your account with:

```bash
node scripts/claim-local.ts you@example.com
```

To import existing offers, put them in `data/seed.json` (an array of offers,
see `lib/constants.ts` for the fields) and run:

```bash
node scripts/seed.ts
```

The script refuses to import into a non-empty database unless you pass
`--force`.

## MCP server

The server is the `/mcp` route of the web app (Streamable HTTP), so the app
must be running (`bun run dev`). It is protected by OAuth 2.1, with the app
itself (Better Auth) as the authorization server: an MCP client registers
itself (dynamic client registration), sends you to the sign-in page, then to a
consent page, and gets an access token (authorization code + PKCE). The agent
then sees and changes **your** offers only, and its writes show the "AI" badge.

`.mcp.json` registers it for Claude Code when you work in this folder. From a
parent folder, use the same entry:

```json
{
  "mcpServers": {
    "suzaire": { "type": "http", "url": "http://localhost:3000/mcp" }
  }
}
```

| Tool              | What it does                                     |
| ----------------- | ------------------------------------------------ |
| `list_offers`     | List offers, filtered by status, text or blocker |
| `get_offer`       | One offer with its history                       |
| `add_offer`       | Add an offer                                     |
| `update_offer`    | Change an offer's fields, including its status   |
| `add_note`        | Add a note to an offer's history                 |
| `get_cover_letter` | Cover letter metadata and a signed download URL |
| `request_cover_letter_upload` | Signed URL to PUT a cover letter (PDF, ODT, DOCX, 10 MB) |
| `delete_cover_letter` | Remove the cover letter                      |

Cover letters are stored in R2 (binding `DOCS`; emulated locally by `bun run
dev`). An agent cannot send a file inside a tool call, so it gets a short-lived
signed URL and sends the file with `curl -T letter.pdf "<url>"`.

The first time, Claude Code asks you to authenticate the server (`/mcp`, then
"Authenticate"): it opens the sign-in page in your browser. The URL in
`.mcp.json` must match `BETTER_AUTH_URL` (same host and port: `localhost` and
`127.0.0.1` differ), since the token is issued for `<BETTER_AUTH_URL>/mcp`.

claude.ai (custom connector) needs the app at a public HTTPS URL, with
`BETTER_AUTH_URL` set to it; add `<BETTER_AUTH_URL>/mcp` as the connector URL.

OAuth endpoints, all derived from `BETTER_AUTH_URL`:

| Path                                                  | What                                       |
| ----------------------------------------------------- | ------------------------------------------ |
| `/.well-known/oauth-protected-resource/mcp`           | Protected resource metadata (RFC 9728)     |
| `/.well-known/oauth-authorization-server/api/auth`    | Authorization server metadata (RFC 8414)   |
| `/api/auth/oauth2/register`, `/authorize`, `/token`   | Registration, authorization, token         |
| `/consent`                                            | Consent page                               |

## Configuration

| Variable              | Default               | Purpose                                                                          |
| --------------------- | --------------------- | -------------------------------------------------------------------------------- |
| `SUZAIRE_DB`          | local D1 file         | SQLite file used by scripts and tests (default: the D1 file in `.wrangler/state`) |
| `SUZAIRE_ROOT`        | the current directory | Project root for that path                                                       |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | see `.dev.vars.example` | Authentication, in `.dev.vars` (not `.env`) |
| `ALLOWED_DEV_ORIGINS` | none                  | Extra hosts allowed to open the dev server (comma-separated, e.g. a LAN address) |

`SUZAIRE_*` go in the environment of the script; the Worker variables go in `.dev.vars` (not versioned).

## Scripts

| Command             | What it does                |
| ------------------- | --------------------------- |
| `bun run dev`       | Start the dev server        |
| `bun run build`     | Build for production        |
| `bun run start`     | Start the production server |
| `bun run typecheck` | Type-check with `tsc`       |
| `bun run lint`      | Lint with ESLint            |
| `bun run format`    | Format with Prettier        |
| `bun run test`      | Run the tests               |
| `bun run db:generate` / `db:migrate` | Create / apply Drizzle migrations (local D1) |
| `bun run db:migrate:remote` | Apply the migrations to the real D1 database (remote) |
| `bun run deploy` | Build the Worker and deploy it live (see below) |
| `bun run upload` | Build the Worker and upload a version without making it live |
| `bun run i18n:check` | Check that `en` and `fr` have the same keys |

## Deploying the preview

The first deployment is a **preview** version at `https://preview-suzaire.vincentdh.workers.dev`,
not a real launch: the privacy policy is still a draft
(`docs/privacy-todo.md`).

### Already in place

- D1 database `suzaire` and R2 bucket `suzaire-docs`, bound in
  `wrangler.jsonc` (`DB`, `DOCS`).
- Secrets on the Worker: `BETTER_AUTH_SECRET`, `GITHUB_CLIENT_ID`,
  `GITHUB_CLIENT_SECRET` (`bunx wrangler secret list` shows their names).
- `BETTER_AUTH_URL` in the `vars` of `wrangler.jsonc` is the address of the
  deployed (live) Worker, `https://suzaire.egvh.ca`. A preview version gets its
  own value on the command line (`bun run upload:preview`), so the file is
  never edited to preview. `.dev.vars` is never uploaded: it only overrides
  values locally.

### GitHub OAuth App

In the GitHub OAuth App used by the Worker, set the homepage to
`https://preview-suzaire.vincentdh.workers.dev` and the authorization
callback URL to
`https://preview-suzaire.vincentdh.workers.dev/api/auth/callback/github`. A GitHub
OAuth App has a single callback URL, so local development needs its own app
(callback `http://localhost:3000/api/auth/callback/github`).

### Commands

```bash
bun run db:migrate:remote   # apply the migrations to the real D1 first
bun run upload:preview      # build, then upload a version under the alias "preview"
```

Apply the migrations first: the new code expects the new schema.

- `upload:preview` (`wrangler versions upload --preview-alias preview`) uploads
  a version **without making it live**. It is served at the stable address
  `https://preview-suzaire.vincentdh.workers.dev`; uploading again with the
  same alias replaces what that address serves. The deployed version, and
  `suzaire.egvh.ca` later, are untouched. The version's `BETTER_AUTH_URL` is
  the alias address, which is what sign-in, cookies, OAuth and the MCP
  endpoint check the origin against.
- Each upload also has its own address (`<version>-suzaire.vincentdh.workers.dev`);
  sign-in does not work there (other origin).
- `deploy` (`bun run deploy`) is the **live** release: it sends 100% of the
  traffic of the Worker (and of its custom domains) to the new version, with
  `BETTER_AUTH_URL` from `wrangler.jsonc`. Not used yet.
- A preview and the live version share the same D1 database, R2 bucket and
  secrets (they are versions of one Worker): a preview writes to live data.
  Separate environments are planned before going live (`docs/plan.md`).

### Sign-up codes

Sign-up is open, but creating an account (email or GitHub) needs a
**single-use code**, kept in the table `signup_codes`. There is no UI: insert
the codes yourself. The sign-in page asks for the code in "Create one" mode;
signing in to an existing account needs none.

| Column        | Meaning                                                                          |
| ------------- | -------------------------------------------------------------------------------- |
| `code`        | The code (any text; case-sensitive)                                              |
| `valid_from`  | Not null. UTC, inclusive: `2026-12-01` or `2026-12-01 09:00:00`                  |
| `valid_until` | Not null, same format                                                            |
| `used_on`     | Set when the code is used (ISO); `NULL` while available                          |
| `used_by`     | The account created with it (`user.id`); `NULL` if that account was deleted      |

```bash
# the real D1 (use --local for the local one)
bunx wrangler d1 execute DB --remote --command \
  "INSERT INTO signup_codes (code, valid_from, valid_until) VALUES ('$(openssl rand -hex 8)', date('now'), date('now', '+30 days'))"
bunx wrangler d1 execute DB --remote --command "SELECT code, valid_until, used_on, used_by FROM signup_codes"
```

The code is checked twice, and used up only at the end:

1. The sign-in page asks `POST /api/auth/signup-code/check` before an email
   sign-up and before sending you to GitHub (nothing is used; limited to 10
   checks per minute per IP).
2. The server checks it again before creating the account.
3. Once the account exists, one atomic update sets `used_on` and `used_by`
   together. If two sign-ups raced for the same code, the loser's account is
   removed again. A sign-up that fails for another reason leaves the code
   unused. Apply the migration first (`bun run db:migrate:remote`).

### Local data

`scripts/claim-local.ts` and `scripts/seed.ts` work on the local SQLite file
only (`node:sqlite`); they cannot reach the remote D1, and there is no import
into the deployed app. The preview starts empty. Keep your real data in the
local app for now (it is untouched by the deployment), and treat the preview
as a test bed; a remote import (export of your offers, remapped to the new
account's user id) is future work.

## For AI agents

`AGENTS.md` describes the data model, the statuses, the rules agents follow
and the project's conventions.
