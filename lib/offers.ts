import { and, asc, desc, eq, inArray, or, sql, type SQL } from "drizzle-orm"

// Shared by Next.js and the MCP server: relative imports with .ts, erasable TS only.
// Every function takes a context first and only sees the offers of `ctx.userId`.

import {
  STATUSES,
  STATUS_CODES,
  SENT_STATUSES,
  WORK_MODES,
  LANGUAGES,
  statusLabel,
  isStatus,
  isSent,
} from "./constants.ts"
import type {
  Actor,
  EventPayload,
  StatusCode,
  WorkMode,
  Language,
  Offer,
  OfferEvent,
} from "./constants.ts"
import type { Ctx } from "./context.ts"
import { OfferError } from "./errors.ts"
import { documents, offerEvents, offers } from "./schema.ts"

export { STATUSES, STATUS_CODES, SENT_STATUSES, WORK_MODES, LANGUAGES, statusLabel, isStatus, isSent }
export type { Actor, StatusCode, WorkMode, Language, Offer, OfferEvent }
export { OfferError } from "./errors.ts"
export type { Ctx, Db } from "./context.ts"

export type OfferInput = Partial<Omit<Offer, "id">> & { employer: string }
export type OfferPatch = Partial<Omit<Offer, "id">>

const FIELDS = [
  "employer",
  "title",
  "url",
  "source",
  "language",
  "location",
  "work_mode",
  "job_type",
  "salary_min",
  "salary_max",
  "status",
  "seen_at",
  "updated_at",
  "folder",
  "notes",
  "blocker",
  "sent_at",
] as const
type Field = (typeof FIELDS)[number]

// Dates and times in the context's time zone: YYYY-MM-DD and YYYY-MM-DD HH:MM:SS.
function local(timeZone: string, d = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d)
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`
}
export const today = (ctx: Ctx) => local(ctx.timeZone).slice(0, 10)
export const now = (ctx: Ctx) => local(ctx.timeZone)

function clean(value: unknown): string | number | null {
  if (value === undefined || value === null) return null
  if (typeof value === "string") {
    const trimmed = value.trim()
    return trimmed === "" ? null : trimmed
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  return String(value)
}

// Plain object without the owner column (React Server Components need plain objects).
function toOffer(row: typeof offers.$inferSelect): Offer {
  const offer: Partial<typeof offers.$inferSelect> = { ...row }
  delete offer.user_id
  return offer as Offer
}

function toEvent(row: typeof offerEvents.$inferSelect): OfferEvent {
  return { ...row } as unknown as OfferEvent
}

export type ListFilters = {
  status?: StatusCode | StatusCode[]
  q?: string
  sort?: "updated" | "seen" | "salary" | "employer"
  limit?: number
  /** true: only offers with a blocker; false: only offers without one. */
  blocked?: boolean
}

const hasBlocker = sql`coalesce(${offers.blocker}, '') <> ''`

export async function listOffers(ctx: Ctx, filters: ListFilters = {}): Promise<Offer[]> {
  const where: (SQL | undefined)[] = [eq(offers.user_id, ctx.userId)]
  const statuses = filters.status
    ? Array.isArray(filters.status)
      ? filters.status
      : [filters.status]
    : []
  if (statuses.length) where.push(inArray(offers.status, statuses))
  if (filters.blocked !== undefined) {
    where.push(filters.blocked ? hasBlocker : sql`coalesce(${offers.blocker}, '') = ''`)
  }
  const idMatch = filters.q?.trim().match(/^#(\d+)$/)
  if (idMatch) {
    // "#12" finds offer 12 only.
    where.push(eq(offers.id, Number(idMatch[1])))
  } else if (filters.q?.trim()) {
    const escaped = filters.q.trim().toLowerCase().replace(/[\\%_]/g, "\\$&")
    const like = `%${escaped}%`
    where.push(
      or(
        sql`lower(${offers.employer}) LIKE ${like} ESCAPE '\\'`,
        sql`lower(${offers.title}) LIKE ${like} ESCAPE '\\'`,
        sql`lower(${offers.notes}) LIKE ${like} ESCAPE '\\'`,
        sql`lower(coalesce(${offers.location}, '')) LIKE ${like} ESCAPE '\\'`,
        sql`lower(coalesce(${offers.blocker}, '')) LIKE ${like} ESCAPE '\\'`
      )
    )
  }
  const order = {
    updated: [desc(offers.updated_at), desc(offers.id)],
    seen: [desc(sql`coalesce(${offers.seen_at}, '')`), desc(offers.id)],
    salary: [desc(sql`coalesce(${offers.salary_max}, ${offers.salary_min}, -1)`), desc(offers.id)],
    employer: [asc(sql`lower(${offers.employer})`), asc(offers.id)],
  }[filters.sort ?? "updated"]
  const rows = await ctx.db
    .select()
    .from(offers)
    .where(and(...where))
    .orderBy(...order)
    .limit(filters.limit ?? -1)
  return rows.map(toOffer)
}

export async function statusCounts(ctx: Ctx): Promise<Record<StatusCode, number>> {
  const counts = Object.fromEntries(STATUSES.map((s) => [s.code, 0])) as Record<StatusCode, number>
  const rows = await ctx.db
    .select({ status: offers.status, n: sql<number>`count(*)` })
    .from(offers)
    .where(eq(offers.user_id, ctx.userId))
    .groupBy(offers.status)
  for (const { status, n } of rows) {
    if (isStatus(status)) counts[status] += Number(n)
  }
  return counts
}

export async function countBlocked(ctx: Ctx): Promise<number> {
  const [row] = await ctx.db
    .select({ n: sql<number>`count(*)` })
    .from(offers)
    .where(and(eq(offers.user_id, ctx.userId), hasBlocker))
  return Number(row.n)
}

export async function getOffer(ctx: Ctx, id: number): Promise<Offer | null> {
  const [row] = await ctx.db
    .select()
    .from(offers)
    .where(and(eq(offers.id, id), eq(offers.user_id, ctx.userId)))
  return row ? toOffer(row) : null
}

/** History of one offer, oldest first. Empty when the offer is not the user's. */
export async function listEvents(ctx: Ctx, offerId: number): Promise<OfferEvent[]> {
  return (await listEventsByOffer(ctx, [offerId]))[offerId] ?? []
}

/** History of several offers in one query: { [offerId]: events, oldest first }. */
export async function listEventsByOffer(
  ctx: Ctx,
  offerIds: number[]
): Promise<Record<number, OfferEvent[]>> {
  const result: Record<number, OfferEvent[]> = {}
  for (const id of offerIds) result[id] = []
  if (!offerIds.length) return result
  const rows = await ctx.db
    .select({ event: offerEvents })
    .from(offerEvents)
    .innerJoin(offers, eq(offerEvents.offer_id, offers.id))
    .where(and(eq(offers.user_id, ctx.userId), inArray(offerEvents.offer_id, offerIds)))
    .orderBy(asc(offerEvents.at), asc(offerEvents.id))
  for (const { event } of rows) result[event.offer_id].push(toEvent(event))
  return result
}

// Writes are atomic: an offer change and its history events go into one D1
// `batch()` (one transaction; D1 has no interactive transactions). A failing
// statement rolls back the whole batch.

/** The insert of `events`, not run (for a batch). `offerId` may be SQL (`last_insert_rowid()`). */
export function insertEvents(ctx: Ctx, offerId: number | SQL, events: EventPayload[], at = now(ctx)) {
  return ctx.db
    .insert(offerEvents)
    .values(events.map((e) => ({ offer_id: offerId as number, at, kind: e.kind, data: e.data, actor: ctx.actor })))
}

const MAX_LENGTH = 10_000
const DATE = /^\d{4}-\d{2}-\d{2}$/

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

function validate(data: OfferPatch) {
  if (data.status !== undefined && !isStatus(data.status)) {
    throw new OfferError("unknown_status", { status: String(data.status) })
  }
  if (data.employer !== undefined && !String(data.employer).trim()) {
    throw new OfferError("employer_required")
  }
  const invalid = (field: string) => new OfferError("invalid_field", { field })
  if (data.language != null && data.language !== ("" as never) && !LANGUAGES.some((l) => l.code === data.language)) {
    throw invalid("language")
  }
  if (data.work_mode != null && data.work_mode !== ("" as never) && !WORK_MODES.some((m) => m.code === data.work_mode)) {
    throw invalid("work_mode")
  }
  for (const field of ["seen_at", "sent_at"] as const) {
    const value = clean(data[field])
    if (value !== null && !DATE.test(String(value))) throw invalid(field)
  }
  const url = clean(data.url)
  if (url !== null && !isHttpUrl(String(url))) throw invalid("url")
  for (const [field, value] of Object.entries(data)) {
    if (typeof value === "string" && value.length > MAX_LENGTH) throw invalid(field)
  }
}

export async function createOffer(ctx: Ctx, input: OfferInput): Promise<Offer> {
  validate(input)
  const values: Record<Field, string | number | null> = {
    employer: clean(input.employer),
    title: clean(input.title) ?? "",
    url: clean(input.url),
    source: clean(input.source),
    language: clean(input.language),
    location: clean(input.location),
    work_mode: clean(input.work_mode),
    job_type: clean(input.job_type),
    salary_min: clean(input.salary_min),
    salary_max: clean(input.salary_max),
    status: clean(input.status) ?? "new",
    // An explicit null (e.g. from the seed) means "unknown date".
    seen_at: "seen_at" in input ? clean(input.seen_at) : today(ctx),
    updated_at: clean(input.updated_at) ?? today(ctx),
    folder: clean(input.folder),
    notes: clean(input.notes) ?? "",
    blocker: clean(input.blocker),
    sent_at: clean(input.sent_at),
  }
  // The event needs the new id: inside the batch (one transaction, one
  // connection), last_insert_rowid() is the offer just inserted.
  const [[row]] = await ctx.db.batch([
    ctx.db
      .insert(offers)
      .values({ ...values, user_id: ctx.userId } as typeof offers.$inferInsert)
      .returning(),
    insertEvents(ctx, sql`last_insert_rowid()`, [{ kind: "created", data: { status: values.status as StatusCode } }]),
  ])
  return toOffer(row)
}

export async function updateOffer(ctx: Ctx, id: number, patch: OfferPatch): Promise<Offer> {
  return writeUpdate(ctx, id, patch, [])
}

/** `updateOffer`, plus `extra` events written in the same batch (even when no field changes). */
async function writeUpdate(ctx: Ctx, id: number, patch: OfferPatch, extra: EventPayload[]): Promise<Offer> {
  const current = await getOffer(ctx, id)
  if (!current) throw new OfferError("offer_not_found", { id })
  validate(patch)
  // Moving to "Sent" without a date: the application was sent today.
  if (patch.status === "sent" && current.status !== "sent") {
    const date = "sent_at" in patch ? clean(patch.sent_at) : current.sent_at
    if (!date) patch = { ...patch, sent_at: today(ctx) }
  }
  const changed: Field[] = []
  const values: (string | number | null)[] = []
  for (const field of FIELDS) {
    if (field === "updated_at" || !(field in patch)) continue
    let value = clean(patch[field])
    if (field === "title" || field === "notes") value = value ?? ""
    if (value === current[field]) continue
    changed.push(field)
    values.push(value)
  }
  if (!changed.length) {
    if (extra.length) await insertEvents(ctx, id, extra)
    return current
  }
  const updatedAt = String(clean(patch.updated_at) ?? today(ctx))
  const set = Object.fromEntries(changed.map((f, i) => [f, values[i]])) as Partial<typeof offers.$inferInsert>
  const events: EventPayload[] = []
  if (changed.includes("blocker")) {
    const blocker = values[changed.indexOf("blocker")]
    events.push(
      blocker
        ? { kind: "blocker_set", data: { blocker: String(blocker) } }
        : { kind: "blocker_lifted", data: {} }
    )
  }
  if (changed.includes("status")) {
    events.push({ kind: "status", data: { from: current.status, to: patch.status as StatusCode } })
  }
  if (changed.includes("sent_at")) {
    const sentAt = values[changed.indexOf("sent_at")]
    events.push(
      sentAt ? { kind: "sent_set", data: { date: String(sentAt) } } : { kind: "sent_cleared", data: {} }
    )
  }
  const others = changed.filter((f) => f !== "status" && f !== "blocker" && f !== "sent_at")
  if (others.length) events.push({ kind: "fields", data: { fields: others } })
  events.push(...extra)
  const update = ctx.db
    .update(offers)
    .set({ ...set, updated_at: updatedAt })
    .where(and(eq(offers.id, id), eq(offers.user_id, ctx.userId)))
    .returning()
  const [[row]] = events.length ? await ctx.db.batch([update, insertEvents(ctx, id, events)]) : [await update]
  // Deleted between the read and the write: the history insert did not run either.
  if (!row) throw new OfferError("offer_not_found", { id })
  return toOffer(row)
}

/** Change the status; `reason` (why it was rejected, declined, ...) is added to the history. */
export async function setStatus(
  ctx: Ctx,
  id: number,
  status: StatusCode,
  reason?: string
): Promise<Offer> {
  const extra: EventPayload[] = reason?.trim() ? [{ kind: "reason", data: { body: reason.trim() } }] : []
  return writeUpdate(ctx, id, { status }, extra)
}

export async function addNote(ctx: Ctx, id: number, body: string): Promise<OfferEvent[]> {
  if (!(await getOffer(ctx, id))) throw new OfferError("offer_not_found", { id })
  if (!body.trim()) throw new OfferError("note_empty")
  await ctx.db.batch([
    insertEvents(ctx, id, [{ kind: "note", data: { body: body.trim() } }]),
    ctx.db
      .update(offers)
      .set({ updated_at: today(ctx) })
      .where(and(eq(offers.id, id), eq(offers.user_id, ctx.userId))),
  ])
  return listEvents(ctx, id)
}

export async function deleteOffer(ctx: Ctx, id: number): Promise<void> {
  const mine = and(eq(offers.id, id), eq(offers.user_id, ctx.userId))
  // Stored files first: an R2 delete is idempotent, so if the database write
  // fails the retry finds the rows and finishes. The other order could leave
  // an object that no row points to, which nothing would ever clean up.
  const stored = await ctx.db
    .select({ r2_key: documents.r2_key })
    .from(documents)
    .where(and(eq(documents.offer_id, id), eq(documents.user_id, ctx.userId)))
  if (stored.length) {
    if (!ctx.docs) throw new OfferError("storage_unavailable")
    for (const { r2_key } of stored) await ctx.docs.delete(r2_key)
  }
  // The history goes in the same batch. ON DELETE CASCADE would do it too;
  // explicit, it does not depend on the foreign_keys pragma.
  const owned = ctx.db.select({ id: offers.id }).from(offers).where(mine)
  await ctx.db.batch([
    ctx.db.delete(documents).where(inArray(documents.offer_id, owned)),
    ctx.db.delete(offerEvents).where(inArray(offerEvents.offer_id, owned)),
    ctx.db.delete(offers).where(mine),
  ])
}

export async function countOffers(ctx: Ctx): Promise<number> {
  const [row] = await ctx.db
    .select({ n: sql<number>`count(*)` })
    .from(offers)
    .where(eq(offers.user_id, ctx.userId))
  return Number(row.n)
}
