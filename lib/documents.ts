import { and, eq } from "drizzle-orm"

// Shared by Next.js and the MCP server: relative imports with .ts, erasable TS only.
// Cover letters: one per offer, stored in R2 (`ctx.docs`), metadata in D1.
// Every function takes a context first and only sees the documents of `ctx.userId`.
//
// Order of operations (R2 and D1 cannot share a transaction):
// - put: upload the new object under a fresh key, then swap the row and write
//   the history in one D1 batch, then delete the old object. If the batch
//   fails, the new object is deleted again; the old letter stays untouched.
//   The only window left is a failure of that last delete (the old object is
//   then unreferenced); it is swallowed because the replacement succeeded.
// - delete: delete the object first (idempotent), then the row and history.
//   If the batch fails, the row points at a missing object and a retry finishes.

import type { OfferDocument } from "./constants.ts"
import type { Ctx, DocsBucket } from "./context.ts"
import { OfferError } from "./errors.ts"
import { insertEvents, now, today } from "./offers.ts"
import { documents, offers } from "./schema.ts"

export type { OfferDocument }

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
export const DOCUMENT_KIND = "cover_letter"

/** The accepted formats; `content_type` always comes from here, never from the client. */
export const DOCUMENT_FORMATS = {
  pdf: { label: "PDF", contentType: "application/pdf" },
  odt: { label: "ODT", contentType: "application/vnd.oasis.opendocument.text" },
  docx: {
    label: "DOCX",
    contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  },
} as const
export type DocumentFormat = keyof typeof DOCUMENT_FORMATS

/** Format from the file name's extension, or null. */
export function formatOfFilename(filename: string): DocumentFormat | null {
  const ext = /\.([A-Za-z0-9]+)$/.exec(filename.trim())?.[1]?.toLowerCase()
  return ext && ext in DOCUMENT_FORMATS ? (ext as DocumentFormat) : null
}

/** A display name that is safe in headers and UI: no path, control or reserved characters, 100 characters at most, original extension kept. */
export function sanitizeFilename(filename: string, format: DocumentFormat): string {
  let name = filename.split(/[\\/]/).pop() ?? ""
  name = name.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069"*:<>?|;%]/g, "").replace(/\s+/g, " ").trim()
  const ext = `.${format}`
  let base = name.toLowerCase().endsWith(ext) ? name.slice(0, -ext.length) : name
  base = base.replace(/^\.+/, "").trim().slice(0, 100 - ext.length)
  return `${base || "cover-letter"}${ext}`
}

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8)
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
const startsWith = (b: Uint8Array, s: number[]) => s.every((c, i) => b[i] === c)

type ZipEntry = { method: number; size: number; offset: number }

/** The entries of a ZIP file, read from its central directory (no decompression); null when it is not a well-formed ZIP. */
function zipEntries(b: Uint8Array): Map<string, ZipEntry> | null {
  let eocd = -1
  for (let p = b.length - 22; p >= Math.max(0, b.length - 22 - 0xffff); p--) {
    if (u32(b, p) === 0x06054b50) {
      eocd = p
      break
    }
  }
  if (eocd < 0) return null
  const count = u16(b, eocd + 10)
  let p = u32(b, eocd + 16)
  const entries = new Map<string, ZipEntry>()
  const decoder = new TextDecoder()
  for (let i = 0; i < count; i++) {
    if (p + 46 > b.length || u32(b, p) !== 0x02014b50) return null
    const nameLength = u16(b, p + 28)
    const next = p + 46 + nameLength + u16(b, p + 30) + u16(b, p + 32)
    if (next > b.length) return null
    entries.set(decoder.decode(b.subarray(p + 46, p + 46 + nameLength)), {
      method: u16(b, p + 10),
      size: u32(b, p + 20),
      offset: u32(b, p + 42),
    })
    p = next
  }
  return entries
}

const ODT_MIMETYPE = new TextEncoder().encode(DOCUMENT_FORMATS.odt.contentType)

function odtMimetypeOk(b: Uint8Array, entry: ZipEntry | undefined): boolean {
  if (!entry || entry.method !== 0 || entry.size !== ODT_MIMETYPE.length) return false
  const o = entry.offset
  if (o + 30 > b.length || u32(b, o) !== 0x04034b50) return false
  const start = o + 30 + u16(b, o + 26) + u16(b, o + 28)
  if (start + ODT_MIMETYPE.length > b.length) return false
  return ODT_MIMETYPE.every((c, i) => b[start + i] === c)
}

/**
 * Checks size, extension AND content (magic bytes; ODT and DOCX must be ZIP
 * files with the expected entries). Returns the format and the stored name.
 */
export function validateDocument(
  filename: string,
  bytes: Uint8Array
): { format: DocumentFormat; filename: string; contentType: string } {
  if (bytes.length === 0) throw new OfferError("document_empty")
  if (bytes.length > MAX_DOCUMENT_BYTES) throw new OfferError("document_too_large", { max: MAX_DOCUMENT_BYTES / 1024 / 1024 })
  const format = formatOfFilename(filename)
  if (!format) throw new OfferError("document_type_unsupported")
  const bad = () => new OfferError("document_invalid", { format: DOCUMENT_FORMATS[format].label })
  if (format === "pdf") {
    if (!startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) throw bad() // %PDF-
  } else {
    if (!startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) throw bad() // PK\x03\x04
    const entries = zipEntries(bytes)
    if (!entries) throw bad()
    if (format === "odt" && !odtMimetypeOk(bytes, entries.get("mimetype"))) throw bad()
    if (format === "docx" && !entries.has("word/document.xml")) throw bad()
  }
  return { format, filename: sanitizeFilename(filename, format), contentType: DOCUMENT_FORMATS[format].contentType }
}

/**
 * Reads a request body without ever holding more than `max` bytes: refuses at
 * once on a larger Content-Length, and stops reading at the first chunk that
 * goes over.
 */
export async function readLimited(
  body: ReadableStream<Uint8Array> | null,
  contentLength: string | null,
  max = MAX_DOCUMENT_BYTES
): Promise<Uint8Array> {
  const tooLarge = () => new OfferError("document_too_large", { max: max / 1024 / 1024 })
  const declared = contentLength === null ? NaN : Number(contentLength)
  if (declared > max) throw tooLarge()
  if (!body) return new Uint8Array(0)
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > max) {
      await reader.cancel().catch(() => {})
      throw tooLarge()
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

function toDocument(row: typeof documents.$inferSelect): OfferDocument {
  return {
    id: row.id,
    offer_id: row.offer_id,
    kind: row.kind,
    filename: row.filename,
    content_type: row.content_type,
    size: row.size,
    uploaded_at: row.uploaded_at,
  }
}

async function findRow(ctx: Ctx, offerId: number) {
  const [row] = await ctx.db
    .select()
    .from(documents)
    .where(and(eq(documents.offer_id, offerId), eq(documents.kind, DOCUMENT_KIND), eq(documents.user_id, ctx.userId)))
  return row
}

function bucket(ctx: Ctx): DocsBucket {
  if (!ctx.docs) throw new OfferError("storage_unavailable")
  return ctx.docs
}

/** Metadata of an offer's cover letter, or null (also when the offer is not the user's). */
export async function getCoverLetter(ctx: Ctx, offerId: number): Promise<OfferDocument | null> {
  const row = await findRow(ctx, offerId)
  return row ? toDocument(row) : null
}

/** The cover letters of several offers: { [offerId]: metadata }. */
export async function listCoverLetters(ctx: Ctx, offerIds: number[]): Promise<Record<number, OfferDocument>> {
  if (!offerIds.length) return {}
  const rows = await ctx.db
    .select()
    .from(documents)
    .where(and(eq(documents.kind, DOCUMENT_KIND), eq(documents.user_id, ctx.userId)))
  const wanted = new Set(offerIds)
  return Object.fromEntries(rows.filter((r) => wanted.has(r.offer_id)).map((r) => [r.offer_id, toDocument(r)]))
}

/** The letter's metadata and bytes; `document_not_found` when there is none. */
export async function getCoverLetterContent(
  ctx: Ctx,
  offerId: number
): Promise<{ document: OfferDocument; bytes: Uint8Array }> {
  const row = await findRow(ctx, offerId)
  if (!row) throw new OfferError("document_not_found", { id: offerId })
  const object = await bucket(ctx).get(row.r2_key)
  if (!object) throw new OfferError("document_not_found", { id: offerId })
  return { document: toDocument(row), bytes: new Uint8Array(await object.arrayBuffer()) }
}

/** Stores the offer's cover letter, replacing the previous one (and its R2 object). */
export async function putCoverLetter(
  ctx: Ctx,
  offerId: number,
  file: { filename: string; bytes: Uint8Array }
): Promise<{ document: OfferDocument; replaced: boolean }> {
  const [offer] = await ctx.db
    .select({ id: offers.id })
    .from(offers)
    .where(and(eq(offers.id, offerId), eq(offers.user_id, ctx.userId)))
  if (!offer) throw new OfferError("offer_not_found", { id: offerId })
  const checked = validateDocument(file.filename, file.bytes)
  const docs = bucket(ctx)
  const previous = await findRow(ctx, offerId)

  const key = `${ctx.userId}/${offerId}/${DOCUMENT_KIND}/${crypto.randomUUID()}`
  await docs.put(key, file.bytes, { httpMetadata: { contentType: checked.contentType } })
  const values = {
    user_id: ctx.userId,
    offer_id: offerId,
    kind: DOCUMENT_KIND,
    filename: checked.filename,
    content_type: checked.contentType,
    size: file.bytes.length,
    r2_key: key,
    uploaded_at: now(ctx),
  } as const
  let row: typeof documents.$inferSelect
  try {
    const [[inserted]] = await ctx.db.batch([
      ctx.db
        .insert(documents)
        .values(values)
        .onConflictDoUpdate({ target: [documents.offer_id, documents.kind], set: values })
        .returning(),
      insertEvents(ctx, offerId, [
        { kind: previous ? "letter_replaced" : "letter_added", data: { filename: checked.filename } },
      ]),
      ctx.db
        .update(offers)
        .set({ updated_at: today(ctx) })
        .where(and(eq(offers.id, offerId), eq(offers.user_id, ctx.userId))),
    ])
    row = inserted
  } catch (error) {
    await docs.delete(key).catch(() => {}) // never leave the new object behind
    throw error
  }
  if (previous && previous.r2_key !== key) await docs.delete(previous.r2_key).catch(() => {})
  return { document: toDocument(row), replaced: Boolean(previous) }
}

/** Removes the offer's cover letter (object, row), with a history event. */
export async function deleteCoverLetter(ctx: Ctx, offerId: number): Promise<void> {
  const row = await findRow(ctx, offerId)
  if (!row) throw new OfferError("document_not_found", { id: offerId })
  await bucket(ctx).delete(row.r2_key)
  await ctx.db.batch([
    ctx.db.delete(documents).where(and(eq(documents.id, row.id), eq(documents.user_id, ctx.userId))),
    insertEvents(ctx, offerId, [{ kind: "letter_removed", data: { filename: row.filename } }]),
    ctx.db
      .update(offers)
      .set({ updated_at: today(ctx) })
      .where(and(eq(offers.id, offerId), eq(offers.user_id, ctx.userId))),
  ])
}

/** `Content-Disposition` for a download: attachment, ASCII fallback plus RFC 5987 name. */
export function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_")
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`
}
