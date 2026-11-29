import { getDb } from "./db.ts"

// Shared by Next.js and the MCP server: relative imports with .ts, erasable TS only.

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
import type { Actor, StatusCode, WorkMode, Language, Offer, OfferEvent } from "./constants.ts"

export { STATUSES, STATUS_CODES, SENT_STATUSES, WORK_MODES, LANGUAGES, statusLabel, isStatus, isSent }
export type { Actor, StatusCode, WorkMode, Language, Offer, OfferEvent }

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

// Local time (not UTC): YYYY-MM-DD and YYYY-MM-DD HH:MM:SS.
function local(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
const today = () => local().slice(0, 10)
const now = () => local()

function clean(value: unknown): string | number | null {
  if (value === undefined || value === null) return null
  if (typeof value === "string") {
    const trimmed = value.trim()
    return trimmed === "" ? null : trimmed
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  return String(value)
}

// node:sqlite returns null-prototype rows; React Server Components need plain objects.
function toOffer(row: Record<string, unknown>): Offer {
  return { ...row } as unknown as Offer
}

export type ListFilters = {
  status?: StatusCode | StatusCode[]
  q?: string
  sort?: "updated" | "seen" | "salary" | "employer"
  limit?: number
  /** true: only offers with a blocker; false: only offers without one. */
  blocked?: boolean
}

export function listOffers(filters: ListFilters = {}): Offer[] {
  const where: string[] = []
  const params: (string | number)[] = []
  const statuses = filters.status
    ? Array.isArray(filters.status)
      ? filters.status
      : [filters.status]
    : []
  if (statuses.length) {
    where.push(`status IN (${statuses.map(() => "?").join(", ")})`)
    params.push(...statuses)
  }
  if (filters.blocked !== undefined) {
    where.push(filters.blocked ? "coalesce(blocker, '') <> ''" : "coalesce(blocker, '') = ''")
  }
  const idMatch = filters.q?.trim().match(/^#(\d+)$/)
  if (idMatch) {
    // "#12" finds offer 12 only.
    where.push("id = ?")
    params.push(Number(idMatch[1]))
  } else if (filters.q?.trim()) {
    const like = `%${filters.q.trim().toLowerCase()}%`
    where.push(
      "(lower(employer) LIKE ? OR lower(title) LIKE ? OR lower(notes) LIKE ? OR lower(coalesce(location, '')) LIKE ? OR lower(coalesce(blocker, '')) LIKE ?)"
    )
    params.push(like, like, like, like, like)
  }
  const order = {
    updated: "updated_at DESC, id DESC",
    seen: "coalesce(seen_at, '') DESC, id DESC",
    salary: "coalesce(salary_max, salary_min, -1) DESC, id DESC",
    employer: "lower(employer) ASC, id ASC",
  }[filters.sort ?? "updated"]
  let sql = `SELECT * FROM offers${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY ${order}`
  if (filters.limit) {
    sql += " LIMIT ?"
    params.push(filters.limit)
  }
  return getDb()
    .prepare(sql)
    .all(...params)
    .map((r) => toOffer(r as Record<string, unknown>))
}

export function statusCounts(): Record<StatusCode, number> {
  const counts = Object.fromEntries(STATUSES.map((s) => [s.code, 0])) as Record<StatusCode, number>
  for (const row of getDb().prepare("SELECT status, count(*) AS n FROM offers GROUP BY status").all()) {
    const { status, n } = row as { status: string; n: number }
    if (isStatus(status)) counts[status] += n
  }
  return counts
}

export function countBlocked(): number {
  const row = getDb().prepare("SELECT count(*) AS n FROM offers WHERE coalesce(blocker, '') <> ''").get() as { n: number }
  return row.n
}

export function getOffer(id: number): Offer | null {
  const row = getDb().prepare("SELECT * FROM offers WHERE id = ?").get(id)
  return row ? toOffer(row as Record<string, unknown>) : null
}

export function listEvents(offerId: number): OfferEvent[] {
  return getDb()
    .prepare("SELECT * FROM offer_events WHERE offer_id = ? ORDER BY at ASC, id ASC")
    .all(offerId)
    .map((r) => ({ ...r }) as unknown as OfferEvent)
}

// Who writes the history: the MCP server sets "ai" once at startup; the web UI stays "human".
let actor: Actor = "human"
export function setActor(value: Actor) {
  actor = value
}

function addEvent(offerId: number, kind: OfferEvent["kind"], body: string, at = now()) {
  getDb()
    .prepare("INSERT INTO offer_events (offer_id, at, kind, body, actor) VALUES (?, ?, ?, ?, ?)")
    .run(offerId, at, kind, body, actor)
}

function validate(data: OfferPatch) {
  if (data.status !== undefined && !isStatus(data.status)) {
    throw new Error(`Unknown status: ${data.status}`)
  }
  if (data.employer !== undefined && !String(data.employer).trim()) {
    throw new Error("The employer is required.")
  }
}

export function createOffer(input: OfferInput): Offer {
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
    seen_at: "seen_at" in input ? clean(input.seen_at) : today(),
    updated_at: clean(input.updated_at) ?? today(),
    folder: clean(input.folder),
    notes: clean(input.notes) ?? "",
    blocker: clean(input.blocker),
    sent_at: clean(input.sent_at),
  }
  const result = getDb()
    .prepare(
      `INSERT INTO offers (${FIELDS.join(", ")}) VALUES (${FIELDS.map(() => "?").join(", ")})`
    )
    .run(...FIELDS.map((f) => values[f]))
  const id = Number(result.lastInsertRowid)
  addEvent(id, "created", `Added with status "${statusLabel(String(values.status))}"`)
  return getOffer(id)!
}

export function updateOffer(id: number, patch: OfferPatch): Offer {
  const current = getOffer(id)
  if (!current) throw new Error(`Offer not found: ${id}`)
  validate(patch)
  // Moving to "Sent" without a date: the application was sent today.
  if (patch.status === "sent" && current.status !== "sent") {
    const date = "sent_at" in patch ? clean(patch.sent_at) : current.sent_at
    if (!date) patch = { ...patch, sent_at: today() }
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
  if (!changed.length) return current
  const updatedAt = clean(patch.updated_at) ?? today()
  getDb()
    .prepare(
      `UPDATE offers SET ${changed.map((f) => `${f} = ?`).join(", ")}, updated_at = ? WHERE id = ?`
    )
    .run(...values, updatedAt, id)
  if (changed.includes("blocker")) {
    const blocker = values[changed.indexOf("blocker")]
    addEvent(id, "edit", blocker ? `Blocker: ${blocker}` : "Blocker lifted")
  }
  if (changed.includes("status")) {
    addEvent(id, "status", `${statusLabel(current.status)} → ${statusLabel(String(patch.status))}`)
  }
  if (changed.includes("sent_at")) {
    const sentAt = values[changed.indexOf("sent_at")]
    addEvent(id, "edit", sentAt ? `Sent on ${sentAt}` : "Sent date cleared")
  }
  const others = changed.filter((f) => f !== "status" && f !== "blocker" && f !== "sent_at")
  if (others.length) addEvent(id, "edit", `Fields changed: ${others.join(", ")}`)
  return getOffer(id)!
}

export function setStatus(id: number, status: StatusCode, note?: string): Offer {
  const offer = updateOffer(id, { status })
  if (note?.trim()) addNote(id, note)
  return offer
}

export function addNote(id: number, body: string): OfferEvent[] {
  if (!getOffer(id)) throw new Error(`Offer not found: ${id}`)
  if (!body.trim()) throw new Error("The note is empty.")
  addEvent(id, "note", body.trim())
  getDb().prepare("UPDATE offers SET updated_at = ? WHERE id = ?").run(today(), id)
  return listEvents(id)
}

export function deleteOffer(id: number): void {
  getDb().prepare("DELETE FROM offers WHERE id = ?").run(id)
}

export function countOffers(): number {
  const row = getDb().prepare("SELECT count(*) AS n FROM offers").get() as { n: number }
  return row.n
}
