import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider"

import { getAuth } from "@/lib/auth.ts"

// RFC 8414 authorization server metadata for the issuer `<BETTER_AUTH_URL>/api/auth`
// (path-aware form: /.well-known/oauth-authorization-server/api/auth).
// Better Auth's handler only sees /api/auth/*, hence this route.

export const dynamic = "force-dynamic"

export async function GET(request: Request): Promise<Response> {
  return oauthProviderAuthServerMetadata(await getAuth())(request)
}
