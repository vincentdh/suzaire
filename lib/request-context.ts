import { getCloudflareContext } from "@opennextjs/cloudflare"
import { drizzle } from "drizzle-orm/d1"
import { headers } from "next/headers"
import { redirect } from "next/navigation"

import { makeAuth } from "@/lib/auth.ts"
import { canonicalTimeZone, DEFAULT_TIME_ZONE, type Ctx } from "@/lib/context.ts"
import * as schema from "@/lib/schema.ts"

// Web UI only (runs on the Worker). Builds the context of one request.
// The user comes from the Better Auth session; without one, redirect to the sign-in page.
// (A redirect throws: Server Actions must let it through, see `unstable_rethrow`.)

/** The context of the signed-in user, or null without a valid session (route handlers answer 401). */
export async function getCtxOrNull(): Promise<Ctx | null> {
  const { env } = await getCloudflareContext({ async: true })
  const session = await makeAuth(env).api.getSession({ headers: await headers() })
  if (!session) return null
  return {
    db: drizzle(env.DB, { schema }),
    userId: session.user.id,
    actor: "human",
    timeZone: canonicalTimeZone(session.user.timeZone) ?? DEFAULT_TIME_ZONE,
    docs: env.DOCS,
  }
}

export async function getCtx(): Promise<Ctx> {
  const ctx = await getCtxOrNull()
  if (!ctx) redirect("/sign-in")
  return ctx
}
