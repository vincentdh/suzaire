import { getCloudflareContext } from "@opennextjs/cloudflare"
import { nextCookies } from "better-auth/next-js"
import { drizzle } from "drizzle-orm/d1"

import { createAuth } from "@/lib/auth-config.ts"

// Web app only (Worker). Bindings and secrets are per-request on Workers, so
// the Better Auth instance is built per request, never at module level.
// The configuration itself (plugins, OAuth server for MCP) is in lib/auth-config.ts.

/** Whether the GitHub button is shown (both variables set). */
export function githubConfigured(env: CloudflareEnv): boolean {
  return Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET)
}

export function makeAuth(env: CloudflareEnv) {
  return createAuth({
    db: drizzle(env.DB),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    docs: env.DOCS,
    allowSignUp: env.ALLOW_SIGNUP === "true",
    github: githubConfigured(env)
      ? { clientId: env.GITHUB_CLIENT_ID!, clientSecret: env.GITHUB_CLIENT_SECRET! }
      : undefined,
    extraPlugins: [nextCookies()],
  })
}

export async function getAuth() {
  const { env } = await getCloudflareContext({ async: true })
  return makeAuth(env)
}
