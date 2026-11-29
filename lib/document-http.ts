// Shared by Next.js and the tests: relative imports with .ts, erasable TS only.
// HTTP side of the cover letter endpoints: errors as JSON, download and upload responses.

import type { Ctx } from "./context.ts"
import { contentDisposition, getCoverLetterContent, putCoverLetter, readLimited } from "./documents.ts"
import { errorMessage, OfferError, type ErrorCode } from "./errors.ts"

const STATUS: Partial<Record<ErrorCode, number>> = {
  offer_not_found: 404,
  document_not_found: 404,
  document_empty: 400,
  document_invalid: 400,
  document_type_unsupported: 415,
  document_too_large: 413,
  signed_url_invalid: 403,
  signed_url_expired: 403,
  storage_unavailable: 503,
}

const NO_STORE = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" }

export function errorResponse(error: unknown): Response {
  if (error instanceof OfferError) {
    return Response.json(
      { error: errorMessage(error.code, error.params), code: error.code, params: error.params },
      { status: STATUS[error.code] ?? 400, headers: NO_STORE }
    )
  }
  console.error(error)
  return Response.json({ error: "Internal error" }, { status: 500, headers: NO_STORE })
}

export async function downloadResponse(ctx: Ctx, offerId: number): Promise<Response> {
  const { document, bytes } = await getCoverLetterContent(ctx, offerId)
  return new Response(bytes as BodyInit, {
    headers: {
      ...NO_STORE,
      "Content-Type": document.content_type,
      "Content-Length": String(bytes.length),
      "Content-Disposition": contentDisposition(document.filename),
      "X-Content-Type-Options": "nosniff",
    },
  })
}

/** Reads the raw body (never more than the limit), stores it as the offer's letter. */
export async function uploadResponse(ctx: Ctx, request: Request, offerId: number, filename: string): Promise<Response> {
  const bytes = await readLimited(request.body, request.headers.get("content-length"))
  const { document, replaced } = await putCoverLetter(ctx, offerId, { filename, bytes })
  return Response.json({ cover_letter: document, replaced }, { status: replaced ? 200 : 201, headers: NO_STORE })
}
