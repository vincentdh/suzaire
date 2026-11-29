import { getCloudflareContext } from "@opennextjs/cloudflare"
import { drizzle } from "drizzle-orm/d1"

import { DEFAULT_TIME_ZONE, DEFAULT_USER_ID, type Ctx } from "@/lib/context.ts"
import * as schema from "@/lib/schema.ts"

// Web UI only (runs on the Worker). Builds the context of one request.
// The user is the local default until Better Auth (step 5).

export async function getCtx(): Promise<Ctx> {
  const { env } = await getCloudflareContext({ async: true })
  return {
    db: drizzle(env.DB, { schema }),
    userId: DEFAULT_USER_ID,
    actor: "human",
    timeZone: DEFAULT_TIME_ZONE,
  }
}
