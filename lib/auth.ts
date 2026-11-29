import { getCloudflareContext } from "@opennextjs/cloudflare"
import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { nextCookies } from "better-auth/next-js"
import { drizzle } from "drizzle-orm/d1"

import * as authSchema from "@/lib/auth-schema.ts"

// Web app only (Worker). Bindings and secrets are per-request on Workers, so
// the Better Auth instance is built per request, never at module level.

/** Whether the GitHub button is shown (both variables set). */
export function githubConfigured(env: CloudflareEnv): boolean {
  return Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET)
}

export function makeAuth(env: CloudflareEnv) {
  if (!env.BETTER_AUTH_SECRET) {
    throw new Error("BETTER_AUTH_SECRET is not set. Copy .dev.vars.example to .dev.vars.")
  }
  const signUpAllowed = env.ALLOW_SIGNUP === "true"
  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL || undefined,
    database: drizzleAdapter(drizzle(env.DB), { provider: "sqlite", schema: authSchema }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: !signUpAllowed,
      minPasswordLength: 10,
    },
    socialProviders: githubConfigured(env)
      ? {
          github: {
            clientId: env.GITHUB_CLIENT_ID!,
            clientSecret: env.GITHUB_CLIENT_SECRET!,
            disableSignUp: !signUpAllowed,
          },
        }
      : {},
    plugins: [nextCookies()],
  })
}

export async function getAuth() {
  const { env } = await getCloudflareContext({ async: true })
  return makeAuth(env)
}
