import { getCloudflareContext } from "@opennextjs/cloudflare"

import { publicOrigin } from "@/lib/auth-config.ts"
import { downloadResponse, errorResponse, uploadResponse } from "@/lib/document-http.ts"
import { deleteCoverLetter } from "@/lib/documents.ts"
import { getCtxOrNull } from "@/lib/request-context.ts"

// The signed-in user's cover letter for one offer: GET downloads, PUT uploads
// (the raw file as the body, `?filename=` for its name), DELETE removes.
// Session cookie auth: unauthenticated requests get 401 JSON (the proxy does
// not cover this route, so a large upload is never buffered there).

export const dynamic = "force-dynamic"

type Params = { params: Promise<{ id: string }> }

async function authorize(request: Request, id: string) {
  const offerId = Number(id)
  if (!Number.isSafeInteger(offerId)) return { response: Response.json({ error: "Invalid offer id" }, { status: 400 }) }
  if (request.method !== "GET") {
    // Cookie-authenticated writes must come from our own pages.
    const { env } = await getCloudflareContext({ async: true })
    if (request.headers.get("origin") !== publicOrigin(env.BETTER_AUTH_URL)) {
      return { response: Response.json({ error: "Forbidden: cross-origin request" }, { status: 403 }) }
    }
  }
  const ctx = await getCtxOrNull()
  if (!ctx) return { response: Response.json({ error: "Not signed in" }, { status: 401 }) }
  return { ctx, offerId }
}

export async function GET(request: Request, { params }: Params) {
  const auth = await authorize(request, (await params).id)
  if (!auth.ctx) return auth.response
  try {
    return await downloadResponse(auth.ctx, auth.offerId)
  } catch (e) {
    return errorResponse(e)
  }
}

export async function PUT(request: Request, { params }: Params) {
  const auth = await authorize(request, (await params).id)
  if (!auth.ctx) return auth.response
  try {
    return await uploadResponse(auth.ctx, request, auth.offerId, new URL(request.url).searchParams.get("filename") ?? "")
  } catch (e) {
    return errorResponse(e)
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const auth = await authorize(request, (await params).id)
  if (!auth.ctx) return auth.response
  try {
    await deleteCoverLetter(auth.ctx, auth.offerId)
    return Response.json({ deleted: true })
  } catch (e) {
    return errorResponse(e)
  }
}
