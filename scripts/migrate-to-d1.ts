import { existsSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { pathToFileURL } from "node:url"

import { eq, sql } from "drizzle-orm"

import { STATUSES } from "../lib/constants.ts"
import type { EventPayload, StatusCode } from "../lib/constants.ts"
import type { Ctx } from "../lib/context.ts"
import { dbPath, nodeCtx, projectRoot } from "../lib/node-db.ts"
import { offerEvents, offers } from "../lib/schema.ts"

// Usage: node scripts/migrate-to-d1.ts [old-database] [--force]
// Copies the v0 SQLite database (default data/suzaire.db, or SUZAIRE_OLD_DB) into the
// local D1 file (SUZAIRE_DB, or the one created by `bun run db:migrate`) for SUZAIRE_USER_ID
// (default "local"). Offer and event ids are kept. Conversion rules: docs/contract.md,
// "Migration of existing data". Refuses a non-empty target unless --force, which replaces
// the offers (and their history) of that user only.

type OldOffer = {
  id: number
  employer: string
  title: string
  url: string | null
  source: string | null
  language: string | null
  location: string | null
  work_mode: string | null
  job_type: string | null
  salary_min: number | null
  salary_max: number | null
  status: string
  seen_at: string | null
  updated_at: string
  folder: string | null
  notes: string
  blocker: string | null
  sent_at: string | null
}

type OldEvent = {
  id: number
  offer_id: number
  at: string
  kind: string
  body: string
  actor: string | null
}

export type MigrationSummary = {
  offers: number
  events: number
  /** Events that could not be converted and were kept as `legacy`. */
  legacy: number
  /** Events whose offer is missing from the old database. */
  skipped: number
  /** Converted events per kind. */
  kinds: Record<string, number>
}

const CODE_BY_LABEL = new Map<string, StatusCode>(STATUSES.map((s) => [s.label, s.code]))

/**
 * Converts one v0 history row (`kind`, `body`) into a structured payload.
 * Anything that does not match a known text becomes `legacy` with the original text.
 */
export function convertEvent(kind: string, body: string): EventPayload {
  const legacy: EventPayload = { kind: "legacy", data: { body } }
  const text = body.trim()
  let match: RegExpExecArray | null

  switch (kind) {
    case "created": {
      match = /^Added with status "(.+)"$/.exec(text)
      const status = match ? CODE_BY_LABEL.get(match[1]) : undefined
      return status ? { kind: "created", data: { status } } : legacy
    }
    case "status": {
      const parts = text.split(" → ")
      if (parts.length !== 2) return legacy
      const from = CODE_BY_LABEL.get(parts[0])
      const to = CODE_BY_LABEL.get(parts[1])
      return from && to ? { kind: "status", data: { from, to } } : legacy
    }
    case "note": {
      match = /^Reason: (.+)$/.exec(text)
      return match ? { kind: "reason", data: { body: match[1] } } : { kind: "note", data: { body: text } }
    }
    case "edit": {
      if (text === "Blocker lifted") return { kind: "blocker_lifted", data: {} }
      if (text === "Sent date cleared") return { kind: "sent_cleared", data: {} }
      match = /^Blocker: (.+)$/.exec(text)
      if (match) return { kind: "blocker_set", data: { blocker: match[1] } }
      match = /^Sent on (\d{4}-\d{2}-\d{2})$/.exec(text)
      if (match) return { kind: "sent_set", data: { date: match[1] } }
      match = /^Fields changed: (.+)$/.exec(text)
      if (match) return { kind: "fields", data: { fields: match[1].split(", ") } }
      return legacy
    }
    default:
      return legacy
  }
}

function readOldDatabase(file: string): { offers: OldOffer[]; events: OldEvent[] } {
  if (!existsSync(file)) throw new Error(`Old database not found: ${file}`)
  const old = new DatabaseSync(file, { readOnly: true })
  try {
    const rows = old
      .prepare(
        `SELECT id, employer, title, url, source, language, location, work_mode, job_type,
                salary_min, salary_max, status, seen_at, updated_at, folder, notes, blocker, sent_at
         FROM offers ORDER BY id`
      )
      .all() as unknown as OldOffer[]
    const events = old
      .prepare("SELECT id, offer_id, at, kind, body, actor FROM offer_events ORDER BY id")
      .all() as unknown as OldEvent[]
    return { offers: rows, events }
  } finally {
    old.close()
  }
}

/** Copies the offers and history of an old database into the target, for `ctx.userId`. */
export async function migrate(
  ctx: Ctx,
  oldFile: string,
  options: { force?: boolean } = {}
): Promise<MigrationSummary> {
  const old = readOldDatabase(oldFile)

  const [{ n }] = await ctx.db.select({ n: sql<number>`count(*)` }).from(offers)
  if (Number(n) > 0) {
    if (!options.force) {
      throw new Error(
        `The target database already holds ${n} offers. Nothing was imported (use --force to replace the offers of user "${ctx.userId}").`
      )
    }
    await ctx.db.delete(offers).where(eq(offers.user_id, ctx.userId))
  }

  for (const row of old.offers) {
    await ctx.db
      .insert(offers)
      .values({ ...row, user_id: ctx.userId } as typeof offers.$inferInsert)
  }

  const offerIds = new Set(old.offers.map((o) => o.id))
  const summary: MigrationSummary = {
    offers: old.offers.length,
    events: 0,
    legacy: 0,
    skipped: 0,
    kinds: {},
  }
  for (const event of old.events) {
    if (!offerIds.has(event.offer_id)) {
      summary.skipped++
      continue
    }
    const payload = convertEvent(event.kind, event.body)
    if (payload.kind === "legacy") summary.legacy++
    summary.kinds[payload.kind] = (summary.kinds[payload.kind] ?? 0) + 1
    summary.events++
    await ctx.db.insert(offerEvents).values({
      id: event.id,
      offer_id: event.offer_id,
      at: event.at,
      kind: payload.kind,
      data: payload.data,
      actor: event.actor === "human" || event.actor === "ai" ? event.actor : null,
    })
  }
  return summary
}

async function main() {
  const args = process.argv.slice(2)
  const force = args.includes("--force")
  const positional = args.find((arg) => !arg.startsWith("--"))
  const oldFile =
    positional ?? process.env.SUZAIRE_OLD_DB ?? path.join(projectRoot(), "data", "suzaire.db")
  const ctx = nodeCtx("human")

  console.log(`Migrating ${oldFile} into ${dbPath()} for user "${ctx.userId}".`)
  try {
    const s = await migrate(ctx, oldFile, { force })
    const kinds = Object.entries(s.kinds)
      .map(([kind, n]) => `${kind} ${n}`)
      .join(", ")
    console.log(`${s.offers} offers copied.`)
    console.log(`${s.events} events copied (${kinds || "none"}).`)
    console.log(`${s.legacy} events kept as legacy (original text).`)
    if (s.skipped) console.log(`${s.skipped} events skipped: their offer does not exist.`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(
      message.includes("no such table")
        ? `${message}\nRun \`bun run db:migrate\` first to create the local D1 schema.`
        : message
    )
    process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
