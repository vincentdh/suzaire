"use server"

import { refresh } from "next/cache"

import {
  addNote,
  createOffer,
  isStatus,
  setStatus,
  updateOffer,
  type OfferPatch,
} from "@/lib/offers.ts"

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string }

const TEXT_FIELDS = [
  "employer",
  "title",
  "url",
  "source",
  "language",
  "location",
  "work_mode",
  "job_type",
  "status",
  "seen_at",
  "folder",
  "notes",
  "blocker",
  "sent_at",
] as const

function readForm(form: FormData): OfferPatch {
  const data: Record<string, string | number | null> = {}
  for (const field of TEXT_FIELDS) {
    if (form.has(field)) data[field] = String(form.get(field) ?? "")
  }
  for (const field of ["salary_min", "salary_max"] as const) {
    if (!form.has(field)) continue
    const raw = String(form.get(field) ?? "").replace(/[\s$,]/g, "")
    data[field] = raw === "" ? null : Number(raw)
    if (data[field] !== null && !Number.isFinite(data[field])) {
      throw new Error("The salary must be a number.")
    }
  }
  return data as OfferPatch
}

async function run(fn: () => string | void): Promise<ActionResult> {
  try {
    const message = fn() ?? undefined
    refresh()
    return { ok: true, message }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

export async function saveOfferAction(id: number | null, form: FormData): Promise<ActionResult> {
  return run(() => {
    const data = readForm(form)
    const note = String(form.get("new_note") ?? "").trim()
    if (id === null) {
      const offer = createOffer({ ...data, employer: data.employer ?? "" })
      if (note) addNote(offer.id, note)
      return `Offer added: ${offer.employer}`
    }
    updateOffer(id, data)
    if (note) addNote(id, note)
    return "Offer saved"
  })
}

/** Change the status; `reason` (e.g. why it was rejected) is added to the history. */
export async function setStatusAction(id: number, status: string, reason?: string): Promise<ActionResult> {
  return run(() => {
    if (!isStatus(status)) throw new Error(`Unknown status: ${status}`)
    setStatus(id, status, reason?.trim() ? `Reason: ${reason.trim()}` : undefined)
  })
}

/** "Sent!" button: status Sent, sent today. */
export async function markSentAction(id: number): Promise<ActionResult> {
  return run(() => {
    updateOffer(id, { status: "sent", sent_at: "" })
  })
}
