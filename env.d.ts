// Secrets and variables of the Worker (`.dev.vars` locally, `wrangler secret` when deployed).
// The generated cloudflare-env.d.ts only knows the bindings from wrangler.jsonc.
interface CloudflareEnv {
  /** Signs sessions. Required: `openssl rand -base64 32`. */
  BETTER_AUTH_SECRET?: string
  /** Public origin of the app (required): OAuth issuer and MCP resource derive from it. */
  BETTER_AUTH_URL?: string
  /** "true" allows new accounts (email and social). Anything else: sign-in only. */
  ALLOW_SIGNUP?: string
  GITHUB_CLIENT_ID?: string
  GITHUB_CLIENT_SECRET?: string
}
