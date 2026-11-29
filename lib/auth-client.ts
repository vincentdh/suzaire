import { oauthProviderClient } from "@better-auth/oauth-provider/client"
import { inferAdditionalFields } from "better-auth/client/plugins"
import { createAuthClient } from "better-auth/react"

// Browser side. Same origin as the app, so no baseURL.
// oauthProviderClient: on the sign-in and consent pages of an OAuth flow (MCP
// clients), sends the signed authorization request (`oauth_query`) with each
// POST so Better Auth resumes the flow; the response redirect is then followed.
// inferAdditionalFields: the user's `timeZone` (lib/auth-config.ts), sent at sign-up.
export const authClient = createAuthClient({
  plugins: [oauthProviderClient(), inferAdditionalFields({ user: { timeZone: { type: "string", required: false } } })],
})
