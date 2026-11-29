# Suzaire: product plan, organized for parallel agents

**Progress (2026-11-29): waves 0, 1 and 2 are done and merged on `main`, and the
final review has been done.** `plan.md` holds the per-step status and the open
review follow-ups. Steps 7 and 8 were not part of these waves.

Same roadmap as `plan.md` (local single-user MVP to hosted multi-user
product), reorganized so that independent work can run in parallel agents,
each on the cheapest model that can do it. Nothing here is coded yet.

`plan.md` stays the source for the decisions and the content of each step.
This file only adds dependencies, files touched, parallelism and model choice.

## Keeping plan.md up to date

`plan.md` is the source of truth for the roadmap, so it must always reflect
reality. This applies to every agent and every track:

- When a decision changes, a step is completed, or the scope of a step moves,
  update `plan.md` in the same commit as the work. Mark completed steps as
  done there.
- When a track finishes, the agent adds a short status line to its step in
  `plan.md` (done, partly done, blocked, and why).
- Tracks run in separate worktrees, so edit only the lines of your own step to
  limit merge conflicts. Changes to shared sections (Decisions, Open
  questions) go through the main session.
- If this file and `plan.md` disagree, `plan.md` wins: fix this file to match.
- Before declaring a wave finished, the main session rereads `plan.md` and
  checks that it matches the code.

## Decisions

Unchanged. See `plan.md`: Cloudflare Workers with OpenNext, D1, Drizzle, R2
(far off), Better Auth, MCP over Streamable HTTP only, no Markdown export,
fixed statuses, English code with i18next for displayed strings.

## How to read this plan

- **Wave**: a group of steps. Waves run in order; inside a wave, tracks run in
  parallel.
- **Track**: one agent session, in its own git worktree and branch.
- **Model**: the cheapest model expected to do the track well. Upgrade it if
  the track stalls.
- **Cost note**: parallel agents do not reduce total tokens (each one starts
  cold and rereads the context). The saving comes from using Haiku or Sonnet
  where Opus is not needed. Parallelism buys speed.

## Wave 0: trunk (sequential, one session)

Steps 1 and 2 of `plan.md` form one trunk. Step 1's done criterion (the app
runs on a Worker against D1) already requires Drizzle and an async
`lib/offers.ts`, because `node:sqlite` does not run on Workers. The trunk
touches `lib/`, the Server Actions and `mcp/`, so two agents would conflict.

### 0a. Freeze the contract (Opus)

Write it down before any parallel work starts. Every wave 1 track depends on
it. Put it in `docs/contract.md` or in code comments next to the types.

- **Context type**: `{ db, userId, actor }`, and how it is built per request.
- **Drizzle schema** for `offers` and `offer_events`, with `user_id`.
- **Error codes**: `offer_not_found`, … (the full list).
- **History event shape**: `kind`, `from`, `to`, `body`, … and how the UI
  renders each kind.
- **Public signatures** of every function in `lib/offers.ts`.

Done when: another agent can code against the contract without reading the
trunk's implementation.

### 0b. Cloudflare setup and data layer (Sonnet)

- **Depends on**: 0a.
- **Files**: `wrangler.jsonc`, `open-next.config.ts`, `drizzle/`, `lib/db.ts`,
  `lib/offers.ts`, `app/` Server Actions, `mcp/server.ts` (adapted to the
  async API only).
- **Work**: steps 1 and 2 of `plan.md`, except the isolation tests and the
  migration script (wave 1).
- **Done when**: the app runs on a Worker against D1 (private), the
  signatures match the contract, `bun run typecheck` and `bun run lint` pass.

## Wave 1: parallel tracks

Start when wave 0 is merged into `main`. Each track gets its own worktree cut
from `main`.

### 1a. i18n (Haiku or Sonnet)

- **Depends on**: wave 0, and the i18next spec (still pending: do not start
  without it).
- **Files**: `components/`, `app/` pages, `lib/constants.ts` (labels and hints
  move to translation files), `lib/format.ts`, new `locales/`.
- **Work**: step 3 of `plan.md`, plus rendering of the structured history
  events through translation keys.
- **Why a cheap model**: mechanical extraction of strings.
- **Conflict risk**: none with 1b, 1c, 1d if it stays out of `lib/offers.ts`
  and `mcp/`.

### 1b. MCP over HTTP (Sonnet)

- **Depends on**: wave 0 (the context type).
- **Files**: `mcp/`, new `app/mcp/route.ts`, workspace `.mcp.json`.
- **Work**: step 4 of `plan.md`. `registerTools(server, ctx)` as the single
  tool definition, Streamable HTTP route open on localhost only. Remove the
  stdio server only once the route works.
- **Done when**: an MCP client lists and calls every tool over HTTP on
  localhost.

### 1c. Better Auth, web (Opus or Sonnet)

- **Depends on**: wave 0 (D1 and Drizzle).
- **Files**: new `lib/auth.ts`, new auth schema file (separate from the
  offers schema), sign-in pages, middleware.
- **Work**: step 5 of `plan.md`. One instance per request. Email sign-in plus
  one social provider. The local default user becomes a real account that
  owns the existing data.
- **Why a strong model**: security-sensitive. Use Opus if Sonnet's first pass
  has doubtful session or cookie handling.

### 1d. Isolation tests and migration script (Haiku or Sonnet)

- **Depends on**: wave 0 (schema and signatures).
- **Files**: new `tests/`, `scripts/migrate-to-d1.ts`.
- **Work**: the last two bullets of step 2 in `plan.md`. A user never sees
  another user's offers. Migration from the current SQLite database to D1,
  including conversion of existing history events to the structured shape.
- **Why a cheap model**: well-specified by the contract.

### Merge order and shared files

`package.json`, `bun.lock` and `wrangler.jsonc` will conflict. Merge the
tracks one at a time, in this order: 1d, 1b, 1c, 1a. After each merge, the
next track rebases, regenerates `bun.lock` with `bun install`, and re-runs
`bun run typecheck` and `bun run lint`.

Rules for every track:

- Touch only the files listed for the track. Anything else goes back to the
  main session as a question.
- Do not change the contract. If it must change, stop and report.
- Commit on the track's own branch; never push.

## Wave 2: MCP OAuth (sequential, Opus)

- **Depends on**: 1b and 1c, both merged.
- **Files**: the MCP route, auth configuration,
  `/.well-known/oauth-protected-resource`.
- **Work**: step 6 of `plan.md`. Better Auth as the authorization server
  (dynamic client registration, PKCE; check the current plugin first). `401`
  with `WWW-Authenticate` on `/mcp`.
- **Done when**: claude.ai connects to the remote MCP as a connector.
- **Why Opus**: authorization-server correctness is hard to verify by eye.
- **Then**: a review pass of the whole diff (security review plus code
  review) on the strongest model.

## Later

Not worth parallelizing yet; start when the earlier waves are done.

- **Step 7, documents**: blocked by the open question (store or generate).
  `documents` table in D1, content in R2, presigned URLs, MCP tools.
- **Step 8, public launch**: deployment, privacy policy, account deletion
  (Québec Law 25).

## Summary

| Wave | Track | Depends on | Parallel with | Model |
| ---- | ----- | ---------- | ------------- | ----- |
| 0 | 0a Contract | none | none | Opus |
| 0 | 0b Setup and data layer | 0a | none | Sonnet |
| 1 | 1a i18n | wave 0, i18n spec | 1b, 1c, 1d | Haiku or Sonnet |
| 1 | 1b MCP HTTP | wave 0 | 1a, 1c, 1d | Sonnet |
| 1 | 1c Better Auth | wave 0 | 1a, 1b, 1d | Opus or Sonnet |
| 1 | 1d Tests and migration | wave 0 | 1a, 1b, 1c | Haiku or Sonnet |
| 2 | MCP OAuth, then review | 1b, 1c | none | Opus |

## Open questions

- i18next spec (pending): blocks track 1a.
- Documents: store or generate (before step 7).
- Track boundaries above assume the contract is frozen in 0a. If wave 0
  reveals that `lib/offers.ts` needs a different shape, redo the split before
  starting wave 1.
