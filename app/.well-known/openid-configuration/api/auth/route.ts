import { oauthProviderOpenIdConfigMetadata } from "@better-auth/oauth-provider"

import { getAuth } from "@/lib/auth.ts"

// OpenID Connect discovery for the issuer `<BETTER_AUTH_URL>/api/auth`, in the
// RFC 8414 path-aware form that MCP clients try second. The OIDC 1.0 form
// (/api/auth/.well-known/openid-configuration) is served by Better Auth itself.

export const dynamic = "force-dynamic"

export async function GET(request: Request): Promise<Response> {
  return oauthProviderOpenIdConfigMetadata(await getAuth())(request)
}
