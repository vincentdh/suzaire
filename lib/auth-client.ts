import { createAuthClient } from "better-auth/react"

// Browser side. Same origin as the app, so no baseURL.
export const authClient = createAuthClient()
