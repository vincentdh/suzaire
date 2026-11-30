import { mcp } from "@better-auth/mcp"
import { eq } from "drizzle-orm"
import { betterAuth, type BetterAuthPlugin } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { APIError, createAuthEndpoint } from "better-auth/api"
import { jwt } from "better-auth/plugins"

import * as authSchema from "./auth-schema.ts"
import { deleteAccountData } from "./account.ts"
import { canonicalTimeZone, DEFAULT_TIME_ZONE, type DocsBucket } from "./context.ts"
import * as oauthSchema from "./oauth-schema.ts"
import { claimSignupCode, isSignupCodeValid, signupCodeFromHeaders } from "./signup-codes.ts"

// Better Auth configuration, without any Next.js or Worker dependency so tests
// can build it over node:sqlite. Relative imports with .ts, erasable TS only.
// lib/auth.ts builds it per request on the Worker (adds `nextCookies()`).

export type AuthSettings = {
  /** Any Drizzle SQLite database (D1 on the Worker, node:sqlite in tests). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any
  secret: string | undefined
  /** Public origin of the app (`BETTER_AUTH_URL`), e.g. `https://suzaire.example`. */
  baseURL: string | undefined
  github?: { clientId: string; clientSecret: string }
  /** Rate limiting (default on, stored in the database). Tests turn it off. */
  rateLimit?: boolean
  /** R2 bucket holding the users' documents; account deletion erases the objects through it. */
  docs?: DocsBucket
  /** Appended after the built-in plugins (`nextCookies()` must come last). */
  extraPlugins?: BetterAuthPlugin[]
}

/** Seconds a session counts as fresh: deleting the account without a password needs one this recent. */
export const SESSION_FRESH_AGE = 300

/** Better Auth's routes are mounted here; it is also the OAuth issuer path. */
export const AUTH_BASE_PATH = "/api/auth"
/** Path of the MCP endpoint (the OAuth protected resource). */
export const MCP_PATH = "/mcp"
/** Custom scope: read and write the user's offers. `/mcp` requires it. */
export const OFFERS_SCOPE = "offers"
/**
 * Every scope the authorization server knows. A dynamically registered client
 * gets all of them as its capability set, and an authorization request without
 * `scope` falls back to that set, so Claude Code and claude.ai get `offers`
 * without asking for it.
 */
export const OAUTH_SCOPES = ["openid", "profile", "email", "offline_access", OFFERS_SCOPE]

/**
 * The public origin, from configuration only (never from the request's Host
 * header): issuer, resource identifier and redirects are all derived from it.
 */
export function publicOrigin(baseURL: string | undefined): string {
  if (!baseURL) {
    throw new Error("BETTER_AUTH_URL is not set. Copy .dev.vars.example to .dev.vars.")
  }
  const url = new URL(baseURL)
  if (url.pathname !== "/" || url.search || url.hash) {
    throw new Error("BETTER_AUTH_URL must be an origin, without a path (e.g. https://suzaire.example).")
  }
  return url.origin
}

/** OAuth issuer (authorization server identifier). */
export function issuerUrl(baseURL: string | undefined): string {
  return publicOrigin(baseURL) + AUTH_BASE_PATH
}

/** Canonical MCP resource identifier: the `aud` of every MCP access token. */
export function mcpResourceUrl(baseURL: string | undefined): string {
  return publicOrigin(baseURL) + MCP_PATH
}

function invalidSignupCode() {
  return new APIError("FORBIDDEN", {
    message: "Invalid, expired or already used sign-up code",
    code: "INVALID_SIGNUP_CODE",
  })
}

/** Path (under the auth base path) where the sign-in page checks a code before sign-up. */
export const SIGNUP_CODE_CHECK_PATH = "/signup-code/check"

/**
 * `POST /api/auth/signup-code/check` `{ code }` → `{ valid }`: lets the sign-in
 * page refuse a bad code before an email sign-up or the trip to GitHub. It
 * uses nothing up; the real claim happens when the account is created. Behind
 * Better Auth's rate limiter, with a strict rule so codes cannot be guessed.
 */
function signupCodePlugin(db: unknown): BetterAuthPlugin {
  return {
    id: "signup-code",
    endpoints: {
      checkSignupCode: createAuthEndpoint(SIGNUP_CODE_CHECK_PATH, { method: "POST" }, async (ctx) => {
        const code = (ctx.body as { code?: unknown } | undefined)?.code
        const valid = typeof code === "string" && code.length <= 200 && (await isSignupCodeValid(db, code.trim()))
        return ctx.json({ valid })
      }),
    },
    rateLimit: [{ pathMatcher: (path) => path === SIGNUP_CODE_CHECK_PATH, window: 60, max: 10 }],
  }
}

export function createAuth(settings: AuthSettings) {
  if (!settings.secret) {
    throw new Error("BETTER_AUTH_SECRET is not set. Copy .dev.vars.example to .dev.vars.")
  }
  const origin = publicOrigin(settings.baseURL)
  return betterAuth({
    secret: settings.secret,
    baseURL: origin,
    basePath: AUTH_BASE_PATH,
    database: drizzleAdapter(settings.db, {
      provider: "sqlite",
      schema: { ...authSchema, ...oauthSchema },
    }),
    // Shared across Workers: counters live in D1 (table rate_limit), not in
    // the memory of one isolate. Keyed by client IP and path; on Cloudflare the
    // IP is `cf-connecting-ip`, set by the edge (a client cannot forge it).
    // Without it (next dev), every client shares one bucket per path.
    // Better Auth's own stricter rules still apply to sign-in and sign-up
    // (3 per 10 s); the OAuth endpoints are limited by the mcp() plugin below.
    rateLimit: {
      enabled: settings.rateLimit ?? true,
      storage: "database",
      window: 60,
      max: 100,
    },
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    // A session older than this must sign in again to delete the account (when
    // no password is sent): the fresh-session check for GitHub-only accounts.
    session: { freshAge: SESSION_FRESH_AGE },
    user: {
      // Account deletion (Law 25). Password accounts send their password;
      // others need a session created in the last `freshAge` seconds. Our
      // data goes first (R2 objects, then one atomic batch), then Better Auth
      // finds nothing left to delete and clears the cookie. A failure before
      // the batch leaves everything in place; a retry is harmless.
      deleteUser: {
        enabled: true,
        beforeDelete: async (user) => {
          await deleteAccountData({
            db: settings.db,
            userId: user.id,
            actor: "human",
            timeZone: DEFAULT_TIME_ZONE,
            docs: settings.docs,
          })
        },
      },
      additionalFields: {
        // Sent by the sign-up form (the browser's zone); checked by the hooks below.
        timeZone: { type: "string", required: false, defaultValue: DEFAULT_TIME_ZONE, input: true },
      },
    },
    databaseHooks: {
      user: {
        create: {
          // Sign-up needs a single-use code (cookie set by the sign-in page,
          // after it checked the code: email and the GitHub round trip). Checked
          // here again without using it; it is used in `after`, once the account
          // exists. An existing account signing in never reaches these hooks.
          // A missing or unknown zone (GitHub sign-up, odd browser) falls back
          // to the default.
          before: async (data, context) => {
            const code = signupCodeFromHeaders(context?.request?.headers ?? context?.headers)
            if (!(await isSignupCodeValid(settings.db, code))) throw invalidSignupCode()
            return { data: { ...data, timeZone: canonicalTimeZone(data.timeZone) ?? DEFAULT_TIME_ZONE } }
          },
          // The code is used only now (`used_on` and `used_by` together). Two
          // sign-ups that both passed the check above: the one that loses the
          // claim has its account removed again, before any session exists.
          after: async (created, context) => {
            const code = signupCodeFromHeaders(context?.request?.headers ?? context?.headers)
            if (await claimSignupCode(settings.db, code, created.id)) return
            await settings.db.delete(authSchema.user).where(eq(authSchema.user.id, created.id))
            throw invalidSignupCode()
          },
        },
        update: {
          before: async (data) => {
            const changes = { ...data }
            if (data.name !== undefined) {
              const name = String(data.name).trim()
              if (!name || name.length > 100) throw new APIError("BAD_REQUEST", { message: "Invalid name" })
              changes.name = name
            }
            if (data.timeZone !== undefined) {
              const timeZone = canonicalTimeZone(data.timeZone)
              if (!timeZone) throw new APIError("BAD_REQUEST", { message: "Invalid time zone" })
              changes.timeZone = timeZone
            }
            return { data: changes }
          },
        },
      },
    },
    // The JWT plugin's session-token endpoint is not needed: its keys sign
    // OAuth access tokens only.
    disabledPaths: ["/token"],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
    },
    socialProviders: settings.github
      ? { github: settings.github }
      : {},
    plugins: [
      signupCodePlugin(settings.db),
      jwt({ disableSettingJwtHeader: true }),
      // OAuth 2.1 authorization server for MCP clients (claude.ai, Claude Code).
      mcp({
        resource: origin + MCP_PATH,
        // Advertised as scopes_supported (authorization server metadata; the
        // protected resource metadata keeps the non-OIDC ones: `offers`).
        scopes: OAUTH_SCOPES,
        clientRegistrationDefaultScopes: OAUTH_SCOPES,
        loginPage: "/sign-in",
        consentPage: "/consent",
        // MCP clients register themselves (RFC 7591) without credentials.
        // Every such client goes through the consent page before getting a code.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        // Loopback or custom-scheme redirect URIs (Claude Code) register as
        // native clients; https ones (claude.ai) as web clients.
        clientRegistrationDefaultApplicationType: "infer",
        // No client_credentials: every token belongs to a user.
        grantTypes: ["authorization_code", "refresh_token"],
        // Strict refresh-token rotation: a replayed refresh token revokes the family.
        refreshTokenReuseInterval: 0,
        // Per client IP, in the shared database store. Registration is open
        // (no credentials), so it gets the strictest limit.
        rateLimit: {
          register: { window: 3600, max: 10 },
          authorize: { window: 60, max: 30 },
          token: { window: 60, max: 20 },
        },
      }),
      ...(settings.extraPlugins ?? []),
    ],
  })
}

export type Auth = ReturnType<typeof createAuth>
