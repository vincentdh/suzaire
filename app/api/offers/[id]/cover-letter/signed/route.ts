import { getCloudflareContext } from "@opennextjs/cloudflare"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/d1"

import { user } from "@/lib/auth-schema.ts"
import { canonicalTimeZone, DEFAULT_TIME_ZONE, type Ctx } from "@/lib/context.ts"
import { downloadResponse, errorResponse, uploadResponse } from "@/lib/document-http.ts"
import { OfferError } from "@/lib/errors.ts"
import * as schema from "@/lib/schema.ts"
import { verifyToken, type SignedAction } from "@/lib/signed-url.ts"

// Transfers through the signed URLs that the MCP tools hand out
// (`get_cover_letter`, `request_cover_letter_upload`). No session cookie: the
// token in `?token=` binds the user, the offer, the action (GET download, PUT
// upload) and a 10 minute expiry, and is checked before anything is read.
// Writes are logged as actor "ai", since only MCP tools issue these URLs.

export const dynamic = "force-dynamic"

type Params = { params: Promise<{ id: string }> }

async function handle(request: Request, { params }: Params, action: SignedAction) {
  try {
    const offerId = Number((await params).id)
    const { env } = await getCloudflareContext({ async: true })
    if (!env.BETTER_AUTH_SECRET) throw new OfferError("storage_unavailable")
    const claims = await verifyToken(env.BETTER_AUTH_SECRET, new URL(request.url).searchParams.get("token"), { action, offerId })
    const db = drizzle(env.DB, { schema })
    const [row] = await db
      .select({ id: user.id, timeZone: user.timeZone })
      .from(user)
      .where(eq(user.id, claims.u))
      .limit(1)
    if (!row) throw new OfferError("signed_url_invalid")
    const ctx: Ctx = {
      db,
      userId: row.id,
      actor: "ai",
      timeZone: canonicalTimeZone(row.timeZone) ?? DEFAULT_TIME_ZONE,
      docs: env.DOCS,
    }
    return action === "download"
      ? await downloadResponse(ctx, offerId)
      : await uploadResponse(ctx, request, offerId, claims.f ?? "")
  } catch (e) {
    return errorResponse(e)
  }
}

export const GET = (request: Request, context: Params) => handle(request, context, "download")
export const PUT = (request: Request, context: Params) => handle(request, context, "upload")
