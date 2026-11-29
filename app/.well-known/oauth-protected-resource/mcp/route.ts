import { getAuth } from "@/lib/auth.ts"

// RFC 9728 protected resource metadata of the MCP endpoint (resource
// `<BETTER_AUTH_URL>/mcp`), path-aware form. The `mcp()` plugin builds the
// document; Better Auth's onRequest hook answers it for these paths.

export const dynamic = "force-dynamic"

export async function GET(request: Request): Promise<Response> {
  return (await getAuth()).handler(request)
}
