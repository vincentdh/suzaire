import { getCloudflareContext } from "@opennextjs/cloudflare"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { drizzle } from "drizzle-orm/d1"

import { registerTools } from "@/mcp/tools.ts"
import { DEFAULT_TIME_ZONE, DEFAULT_USER_ID, type Ctx } from "@/lib/context.ts"
import * as schema from "@/lib/schema.ts"

// MCP over Streamable HTTP, stateless: a new server and transport per request.
// Open on localhost only until auth (step 6): other hosts and origins get 403.

export const dynamic = "force-dynamic"

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"])

function hostname(hostHeader: string): string {
  // "[::1]:3000" -> "[::1]"; "localhost:3000" -> "localhost"
  return hostHeader.startsWith("[") ? hostHeader.slice(0, hostHeader.indexOf("]") + 1) : hostHeader.split(":")[0]
}

function isLocal(request: Request): boolean {
  const host = request.headers.get("host")
  if (!host || !LOCAL_HOSTS.has(hostname(host).toLowerCase())) return false
  const origin = request.headers.get("origin")
  if (origin) {
    try {
      if (!LOCAL_HOSTS.has(new URL(origin).hostname.replace(/^(?!\[)(.*:.*)$/, "[$1]"))) return false
    } catch {
      return false
    }
  }
  return true
}

async function handle(request: Request): Promise<Response> {
  if (!isLocal(request)) {
    return Response.json({ error: "Forbidden: this endpoint only accepts localhost" }, { status: 403 })
  }
  const { env } = await getCloudflareContext({ async: true })
  const ctx: Ctx = {
    db: drizzle(env.DB, { schema }),
    userId: DEFAULT_USER_ID,
    actor: "ai",
    timeZone: DEFAULT_TIME_ZONE,
  }
  const server = new McpServer({ name: "suzaire", version: "0.1.0" })
  registerTools(server, ctx)
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  await server.connect(transport)
  return transport.handleRequest(request)
}

// Stateless: no standalone SSE stream and no session to close (405 is allowed by the spec).
function notAllowed(): Response {
  return new Response(null, { status: 405, headers: { Allow: "POST" } })
}

export { notAllowed as GET, handle as POST, notAllowed as DELETE }
