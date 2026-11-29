"use server"

import { refresh } from "next/cache"
import { unstable_rethrow } from "next/navigation"

import type { Ctx } from "@/lib/context.ts"
import { getCtx } from "@/lib/request-context.ts"
import { OfferError, errorMessage, type ErrorCode, type ErrorParams } from "@/lib/errors.ts"
import {
  addNote,
  createOffer,
  isStatus,
  setStatus,
  updateOffer,
  type OfferPatch,
} from "@/lib/offers.ts"

/** Failures carry the library error code so the UI can translate them; `error` is the English default. */
export type ActionResult =
  | { ok: true; message?: string; done?: { key: "added" | "saved"; employer?: string } }
  | { ok: false; error: string; code?: ErrorCode; params?: ErrorParams }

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
      throw new OfferError("salary_invalid")
    }
  }
  return data as OfferPatch
}

type Done = NonNullable<Extract<ActionResult, { ok: true }>["done"]>

async function run(fn: (ctx: Ctx) => Promise<Done | void>): Promise<ActionResult> {
  try {
    const done = (await fn(await getCtx())) ?? undefined
    refresh()
    return { ok: true, done }
  } catch (e) {
    unstable_rethrow(e) // sign-in redirect from getCtx()
    if (e instanceof OfferError) {
      return { ok: false, error: errorMessage(e.code, e.params), code: e.code, params: e.params }
    }
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

export async function saveOfferAction(id: number | null, form: FormData): Promise<ActionResult> {
  return run(async (ctx) => {
    const data = readForm(form)
    const note = String(form.get("new_note") ?? "").trim()
    if (id === null) {
      const offer = await createOffer(ctx, { ...data, employer: data.employer ?? "" })
      if (note) await addNote(ctx, offer.id, note)
      return { key: "added", employer: offer.employer }
    }
    await updateOffer(ctx, id, data)
    if (note) await addNote(ctx, id, note)
    return { key: "saved" }
  })
}

/** Change the status; `reason` (e.g. why it was rejected) is added to the history. */
export async function setStatusAction(id: number, status: string, reason?: string): Promise<ActionResult> {
  return run(async (ctx) => {
    if (!isStatus(status)) throw new OfferError("unknown_status", { status })
    await setStatus(ctx, id, status, reason)
  })
}

/** "Sent!" button: status Sent, sent today. */
export async function markSentAction(id: number): Promise<ActionResult> {
  return run(async (ctx) => {
    await updateOffer(ctx, id, { status: "sent", sent_at: "" })
  })
}
