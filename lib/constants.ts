// Constants and types only: safe to import from client components.

export const STATUSES = [
  { code: "new", label: "New", hint: "Spotted, not read in detail yet" },
  { code: "to_review", label: "To review", hint: "Read in detail, meets the criteria; the user decides" },
  { code: "to_apply", label: "To apply", hint: "The user wants to apply; cover letter and résumé to prepare" },
  { code: "ready", label: "Ready", hint: "Cover letter and résumé ready, application not sent yet" },
  { code: "sent", label: "Sent", hint: "Application sent" },
  { code: "no_response", label: "No response", hint: "Sent or started, no answer" },
  { code: "interview", label: "Interview", hint: "Contact or interview obtained" },
  { code: "declined", label: "Declined", hint: "Explicit rejection from the employer" },
  { code: "offer", label: "Offer received", hint: "Job offer received" },
  { code: "rejected_ai", label: "Rejected (AI)", hint: "Rejected by an AI agent: does not meet the criteria (reason in the notes)" },
  { code: "rejected_human", label: "Rejected (human)", hint: "Rejected by the user (reason in the notes)" },
] as const

export type StatusCode = (typeof STATUSES)[number]["code"]

/** Job postings (not applied to): spotted, being evaluated, or rejected. */
export const OFFER_STATUSES: readonly StatusCode[] = ["new", "to_review", "rejected_ai", "rejected_human"]
/** Applications: from "the user wants to apply" to the employer's answer. */
export const APPLICATION_STATUSES: readonly StatusCode[] = [
  "to_apply",
  "ready",
  "sent",
  "no_response",
  "interview",
  "offer",
  "declined",
]

/** Statuses of an application that was sent: they have a "Sent on" date. */
export const SENT_STATUSES: readonly StatusCode[] = ["sent", "no_response", "interview", "declined", "offer"]
export const isSent = (status: string) => (SENT_STATUSES as readonly string[]).includes(status)
export const STATUS_CODES = STATUSES.map((s) => s.code) as unknown as [StatusCode, ...StatusCode[]]

export const WORK_MODES = [
  { code: "remote", label: "Remote" },
  { code: "hybrid", label: "Hybrid" },
  { code: "onsite", label: "On site" },
] as const
export type WorkMode = (typeof WORK_MODES)[number]["code"]

export const LANGUAGES = [
  { code: "fr", label: "French" },
  { code: "en", label: "English" },
] as const
export type Language = (typeof LANGUAGES)[number]["code"]

export function statusLabel(code: string): string {
  return STATUSES.find((s) => s.code === code)?.label ?? code
}

export function isStatus(value: unknown): value is StatusCode {
  return typeof value === "string" && STATUSES.some((s) => s.code === value)
}

export type Offer = {
  id: number
  employer: string
  title: string
  url: string | null
  source: string | null
  language: Language | null
  location: string | null
  work_mode: WorkMode | null
  job_type: string | null
  salary_min: number | null
  salary_max: number | null
  status: StatusCode
  seen_at: string | null
  updated_at: string
  folder: string | null
  notes: string
  /** Task that blocks progress on this offer; null when nothing blocks. */
  blocker: string | null
  /** Date the application was sent (YYYY-MM-DD). */
  sent_at: string | null
}

/**
 * Structured history events: `kind` plus a `data` payload, never rendered text.
 * The UI renders them with `describeEvent` (lib/format.ts), later through i18n keys.
 */
export type EventPayload =
  | { kind: "created"; data: { status: StatusCode } }
  | { kind: "status"; data: { from: StatusCode; to: StatusCode } }
  | { kind: "note"; data: { body: string } }
  /** Why a status change happened (reject, declined). */
  | { kind: "reason"; data: { body: string } }
  | { kind: "blocker_set"; data: { blocker: string } }
  | { kind: "blocker_lifted"; data: Record<string, never> }
  | { kind: "sent_set"; data: { date: string } }
  | { kind: "sent_cleared"; data: Record<string, never> }
  /** Cover letter stored, replaced by another file, or removed. */
  | { kind: "letter_added"; data: { filename: string } }
  | { kind: "letter_replaced"; data: { filename: string } }
  | { kind: "letter_removed"; data: { filename: string } }
  /** Other fields edited; `fields` are column names (employer, notes, ...). */
  | { kind: "fields"; data: { fields: string[] } }
  /** Event written before structured events existed: rendered text kept as is. */
  | { kind: "legacy"; data: { body: string } }

export type EventKind = EventPayload["kind"]
export type EventData = EventPayload["data"]

export type OfferEvent = {
  id: number
  offer_id: number
  at: string
  /** Who did it: "ai" through the MCP server, "human" through the web UI; null for older events. */
  actor: Actor | null
} & EventPayload

export type Actor = "human" | "ai"

/** A document stored for an offer (metadata only; the content is in R2). */
export type OfferDocument = {
  id: number
  offer_id: number
  kind: "cover_letter"
  filename: string
  content_type: string
  size: number
  uploaded_at: string
}
