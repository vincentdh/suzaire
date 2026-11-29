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

## Stack

- [Next.js](https://nextjs.org) 16 (App Router) and React 19
- [shadcn/ui](https://ui.shadcn.com) on [Base UI](https://base-ui.com)
- Cloudflare Workers (OpenNext) and D1 (SQLite) through Drizzle; local emulation, no deploy yet
- [Model Context Protocol](https://modelcontextprotocol.io) TypeScript SDK
- [Bun](https://bun.sh) as the package manager; Node 24 or later to run it

## Getting started

```bash
bun install
cp .dev.vars.example .dev.vars   # then set BETTER_AUTH_SECRET (openssl rand -base64 32)
bun run db:migrate   # create the local D1 database
bun run dev
```

Open <http://localhost:3000> and create your account (sign-up is open while
`ALLOW_SIGNUP=true` in `.dev.vars`; set it to `false` afterwards). GitHub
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
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `ALLOW_SIGNUP` | see `.dev.vars.example` | Authentication, in `.dev.vars` (not `.env`) |
| `ALLOWED_DEV_ORIGINS` | none                  | Extra hosts allowed to open the dev server (comma-separated, e.g. a LAN address) |

Put them in `.env` (see `.env.example`); it is not versioned.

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
| `bun run i18n:check` | Check that `en` and `fr` have the same keys |

## For AI agents

`AGENTS.md` describes the data model, the statuses, the rules agents follow
and the project's conventions.
