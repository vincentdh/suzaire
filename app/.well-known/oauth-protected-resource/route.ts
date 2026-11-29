import { getAuth } from "@/lib/auth.ts"

// Root form of the protected resource metadata (clients fall back to it).
// Same document as ./mcp: the plugin answers both paths.

export const dynamic = "force-dynamic"

export async function GET(request: Request): Promise<Response> {
  return (await getAuth()).handler(request)
}
