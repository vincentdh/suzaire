# Contract frozen by wave 0

What the parallel tracks (wave 1) code against. The code is the reference
(`lib/context.ts`, `lib/schema.ts`, `lib/errors.ts`, `lib/constants.ts`,
`lib/offers.ts`); this file says what must not change without going back to the
main session.

## Context

```ts
type Ctx = { db: Db; userId: string; actor: "human" | "ai"; timeZone: string; docs?: DocsBucket }
```

`docs` is optional so every existing signature stays as it is: it is the R2
bucket (`env.DOCS`, `getCtx()` and the MCP handler set it; scripts do not).
Only `lib/documents.ts` and `deleteOffer` use it. `DocsBucket` is the subset
`put` / `get` / `delete` of `R2Bucket`.

- `db`: async Drizzle SQLite database (D1 on a Worker; `nodeDb()` over
  `node:sqlite` in scripts and tests only).
- `userId`: owner of the data. Every query filters on it. In the web UI, the
  Better Auth user id of the session; on `/mcp`, the `sub` of the OAuth access
  token (the user who approved the MCP client); `DEFAULT_USER_ID` (`"local"`)
  in scripts only. `scripts/claim-local.ts <email>` moves `local` offers to an account.
- `actor`: who writes the history. `"human"` for the web UI, `"ai"` for MCP.
- `timeZone`: IANA name, the user's (`user.time_zone`, set from the browser at
  sign-up; default `America/Toronto`); dates are not UTC.
- Web UI: `getCtx()` in `lib/request-context.ts` builds it per request from the
  `DB` binding and the Better Auth session; without a valid session it calls
  `redirect("/sign-in")` (Server Actions must `unstable_rethrow`).
- MCP: `handleMcpRequest()` in `mcp/handler.ts` builds it per request
  (`actor: "ai"`) once the bearer token is verified (audience
  `<BETTER_AUTH_URL>/mcp`, issuer `<BETTER_AUTH_URL>/api/auth`, expiry, type
  `at+jwt`, user exists); without a valid token, `401` and no `Ctx`.
- No `getDb()` singleton, no global `setActor`.

## Schema (`lib/schema.ts`)

- `offers`: previous columns plus `user_id TEXT NOT NULL`. Index
  `(user_id, status)`. Property names are the column names (snake_case).
- `offer_events`: `id`, `offer_id` (cascade), `at`, `kind`, `data` (JSON),
  `actor` (`human` | `ai` | null). No `body` column.
- Migrations: `bun run db:generate` writes SQL to `drizzle/`;
  `bun run db:migrate` applies it to the local D1. Track 1c adds its auth
  tables in a **separate** schema file (`lib/auth-schema.ts`) and its own
  migration; do not edit `lib/schema.ts` tables.

## Library (`lib/offers.ts`)

All async, `ctx` first: `listOffers`, `statusCounts`, `countBlocked`,
`getOffer`, `listEvents`, `listEventsByOffer(ctx, ids)`, `createOffer`,
`updateOffer`, `setStatus(ctx, id, status, reason?)`, `addNote`, `deleteOffer`,
`countOffers`. A function never returns another user's data; for an offer that
is not the user's, `getOffer` returns `null` and writes throw `offer_not_found`.
Writes are atomic: each write sends the offer change and its history events in
one D1 `batch()` (a single transaction; D1 has no interactive transactions), so
a failing statement leaves neither. `Db` requires `batch` (the node:sqlite
proxy of `lib/node-db.ts` runs a batch inside `BEGIN … COMMIT`).

## Documents (`lib/documents.ts`, `lib/signed-url.ts`)

Table `documents` (`user_id`, `offer_id` cascade, `kind` = `cover_letter`,
`filename`, `content_type`, `size`, `r2_key`, `uploaded_at`), unique
`(offer_id, kind)`. Functions, `ctx` first: `getCoverLetter`,
`listCoverLetters(ctx, ids)`, `getCoverLetterContent`, `putCoverLetter(ctx,
offerId, { filename, bytes })` (replaces; returns `{ document, replaced }`),
`deleteCoverLetter`. R2 key: `{userId}/{offerId}/cover_letter/{uuid}`. `put`
uploads, then swaps the row and logs in one batch, then deletes the old object
(the new object is deleted if the batch fails); delete removes the object
first, then the row. `deleteOffer` deletes the objects before the rows.
Signed token: `{ u, o, action: "download" | "upload", e, f? }`, HMAC-SHA256
with a key derived from `BETTER_AUTH_SECRET`, 10 minutes, bound to the offer
in the URL path.

## Account deletion (`lib/account.ts`)

`deleteAccountData(ctx)` permanently erases everything stored for
`ctx.userId`: the R2 objects of its documents, then in one `db.batch()` its
OAuth access and refresh tokens, consents and the OAuth clients it registered,
its documents, offer events and offers, then Better Auth's `session`,
`account` (password hash, GitHub tokens), `verification` (value = user id, or
identifier = the user's email) and `user` rows. Every statement filters on the
user. Objects first: if any R2 delete fails it throws `storage_unavailable`
before touching D1 (nothing orphaned, nothing dangling; a retry finishes).
Idempotent. Kept: `rate_limit` and `jwks` (not user data).

It runs as Better Auth's `user.deleteUser.beforeDelete` (`lib/auth-config.ts`,
`docs` from `AuthSettings`), behind `POST /api/auth/delete-user`: with
`{ password }` for accounts that have one, otherwise the session must be
fresh (`session.freshAge`, 5 minutes; `SESSION_EXPIRED` otherwise). Better
Auth then finds nothing left and clears the session cookie.

## Errors (`lib/errors.ts`)

`OfferError` carries `code` and `params`. Codes: `offer_not_found {id}`,
`employer_required`, `unknown_status {status}`, `note_empty`, `salary_invalid`,
`invalid_field {field}`, `document_not_found {id}`, `document_empty`,
`document_too_large {max}`, `document_type_unsupported`, `document_invalid {format}`,
`storage_unavailable`, `signed_url_invalid`, `signed_url_expired`.
`errorMessage(code, params)` gives the English default; Server Actions return
`{ ok: false, error, code, params }`; the UI translates by `code`. MCP tools
return the English message.

## History events (`lib/constants.ts`)

`OfferEvent = { id, offer_id, at, actor } & EventPayload` where the payload is
`kind` + `data`:

| kind | data |
| --- | --- |
| `created` | `{ status }` |
| `status` | `{ from, to }` |
| `note` | `{ body }` (user or AI note) |
| `reason` | `{ body }` (why it was rejected or declined) |
| `blocker_set` | `{ blocker }` |
| `blocker_lifted` | `{}` |
| `sent_set` | `{ date }` |
| `sent_cleared` | `{}` |
| `letter_added` | `{ filename }` (cover letter stored) |
| `letter_replaced` | `{ filename }` |
| `letter_removed` | `{ filename }` |
| `fields` | `{ fields: string[] }` |
| `legacy` | `{ body }` (text of an event from before this contract) |

Rendering: `describeEvent` in `lib/format.ts` (English). Track 1a replaces it
with translation keys; do not change the payloads.

## Migration of existing data (track 1d)

The old `data/suzaire.db` has `offer_events(kind IN created|status|note|edit,
body)` and no `user_id`. The script copies offers with `user_id = "local"` and
converts events: `Added with status "X"` to `created`, `A → B` to `status`
(labels back to codes), `Blocker: …` / `Blocker lifted`, `Sent on …` /
`Sent date cleared`, `Fields changed: …`, `Reason: …`; plain `note` stays
`note`; anything it cannot parse becomes `legacy`.

## Rules for tracks

- Shared code (`lib/`, `mcp/`) keeps relative `.ts` imports and erasable
  TypeScript; Worker-only code may use `@/`.
- Node-only code is `lib/node-db.ts` (and scripts). Never import it from the app.
- `bun run typecheck` and `bun run lint` pass before a track is done.
