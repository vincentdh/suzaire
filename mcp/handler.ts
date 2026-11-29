import { requireMcpAuth } from "@better-auth/mcp"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { eq } from "drizzle-orm"
import { decodeProtectedHeader, type JWTPayload } from "jose"

import { issuerUrl, mcpResourceUrl, OFFERS_SCOPE, publicOrigin, type Auth } from "../lib/auth-config.ts"
import { user } from "../lib/auth-schema.ts"
import { canonicalTimeZone, DEFAULT_TIME_ZONE, type Ctx, type Db, type DocsBucket } from "../lib/context.ts"
import { registerTools } from "./tools.ts"

// The MCP endpoint (Streamable HTTP, stateless), as an OAuth 2.1 protected
// resource. Used by app/mcp/route.ts and by the tests. Shared code: relative
// imports with .ts, erasable TS only.
//
// Every request needs `Authorization: Bearer <access token>` issued by our
// Better Auth server for the resource `<BETTER_AUTH_URL>/mcp`:
// - requireMcpAuth checks the signature (local JWKS), issuer, audience (this
//   resource only), expiry and `azp`; without a valid token it answers 401 with
//   `WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource/mcp"`.
// - the token must carry the `offers` scope (requiredScopes): without it, 403
//   with an RFC 6750 `insufficient_scope` challenge naming it.
// - checkAccessToken adds the token type (`at+jwt`, so an ID token is never
//   accepted) and a user that still exists.
// The token's `sub` becomes `ctx.userId`; every write is logged with actor "ai".

/**
 * A browser request must come from our own origin (DNS rebinding, cross-site
 * requests; the MCP spec asks servers to check `Origin`). Requests without
 * `Origin` (MCP clients outside a browser) pass: they still need a token.
 */
export function originAllowed(request: Request, origin: string): boolean {
  const header = request.headers.get("origin")
  if (!header) return true
  try {
    return new URL(header).origin === origin
  } catch {
    return false
  }
}

function presentedToken(request: Request): string | undefined {
  const value = request.headers.get("authorization")
  return value?.match(/^(?:Bearer|DPoP)\s+(\S+)$/i)?.[1]
}

/**
 * The token's user (id and time zone), or null when the (already verified) token is not an
 * OAuth access token (`typ: at+jwt`, RFC 9068) or its user no longer exists.
 */
export async function checkAccessToken(
  request: Request,
  claims: JWTPayload,
  db: Db
): Promise<{ id: string; timeZone: string } | null> {
  const token = presentedToken(request)
  if (!token) return null
  try {
    if (decodeProtectedHeader(token).typ?.toLowerCase() !== "at+jwt") return null
  } catch {
    return null
  }
  if (typeof claims.sub !== "string" || !claims.sub) return null
  const [row] = await db
    .select({ id: user.id, timeZone: user.timeZone })
    .from(user)
    .where(eq(user.id, claims.sub))
    .limit(1)
  return row ? { id: row.id, timeZone: canonicalTimeZone(row.timeZone) ?? DEFAULT_TIME_ZONE } : null
}

function jsonRpcError(status: number, message: string, headers?: HeadersInit): Response {
  return Response.json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }, { status, headers })
}

export type McpHandlerDeps = {
  auth: Auth
  db: Db
  /** `BETTER_AUTH_URL`: the public origin, never the request's Host header. */
  baseURL: string | undefined
  /** R2 bucket for documents (`env.DOCS`). */
  docs?: DocsBucket
  /** `BETTER_AUTH_SECRET`: derives the key of the signed document URLs. */
  secret?: string
  /** Overrides the user's time zone (tests). */
  timeZone?: string
}

export async function handleMcpRequest(request: Request, deps: McpHandlerDeps): Promise<Response> {
  const origin = publicOrigin(deps.baseURL)
  if (!originAllowed(request, origin)) {
    return jsonRpcError(403, "Forbidden: cross-origin request")
  }
  const resource = mcpResourceUrl(deps.baseURL)
  const protectedHandler = requireMcpAuth(
    deps.auth,
    async (req, claims) => {
      const tokenUser = await checkAccessToken(req, claims, deps.db)
      if (!tokenUser) {
        return jsonRpcError(401, "invalid_token", {
          "WWW-Authenticate": `Bearer error="invalid_token", resource_metadata="${origin}/.well-known/oauth-protected-resource${new URL(resource).pathname}"`,
        })
      }
      if (req.method !== "POST") {
        // Stateless: no standalone SSE stream and no session to close (405 is allowed by the spec).
        return new Response(null, { status: 405, headers: { Allow: "POST" } })
      }
      const ctx: Ctx = {
        db: deps.db,
        userId: tokenUser.id,
        actor: "ai",
        timeZone: deps.timeZone ?? tokenUser.timeZone,
        docs: deps.docs,
      }
      const server = new McpServer({ name: "suzaire", version: "0.1.0" })
      registerTools(server, ctx, { signing: { secret: deps.secret, baseURL: deps.baseURL } })
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      })
      await server.connect(transport)
      return transport.handleRequest(req)
    },
    { resource, issuer: issuerUrl(deps.baseURL), requiredScopes: [OFFERS_SCOPE] }
  )
  return protectedHandler(request)
}
