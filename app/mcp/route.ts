import { getCloudflareContext } from "@opennextjs/cloudflare"
import { drizzle } from "drizzle-orm/d1"

import { makeAuth } from "@/lib/auth.ts"
import * as schema from "@/lib/schema.ts"
import { handleMcpRequest } from "@/mcp/handler.ts"

// MCP over Streamable HTTP (`/mcp`), an OAuth 2.1 protected resource: a bearer
// access token from our Better Auth server is required, and its user owns the
// data. Token checks and the server itself: mcp/handler.ts.

export const dynamic = "force-dynamic"

async function handle(request: Request): Promise<Response> {
  const { env } = await getCloudflareContext({ async: true })
  return handleMcpRequest(request, {
    auth: makeAuth(env),
    db: drizzle(env.DB, { schema }),
    baseURL: env.BETTER_AUTH_URL,
    docs: env.DOCS,
    secret: env.BETTER_AUTH_SECRET,
  })
}

export { handle as GET, handle as POST, handle as DELETE }
