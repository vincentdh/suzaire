import { and, eq, isNull, sql } from "drizzle-orm"
import { sqliteTable, text } from "drizzle-orm/sqlite-core"

import { user } from "./auth-schema.ts"

// Single-use sign-up codes: creating an account (email or GitHub) needs one.
// Shared code (relative imports with .ts, erasable TS only). There is no UI:
// codes are inserted by hand, see the README ("Sign-up codes").

/** Cookie the sign-in page sets with the code, for email sign-up and for the GitHub round trip. */
export const SIGNUP_CODE_COOKIE = "suzaire_signup_code"

export const signupCodes = sqliteTable("signup_codes", {
  code: text("code").primaryKey(),
  /** Date or date and time (UTC). Inclusive. Read with SQLite's `unixepoch()`, so `2026-12-01` and `2026-12-01 09:00:00` both work. */
  valid_from: text("valid_from").notNull(),
  /** Same format, inclusive. */
  valid_until: text("valid_until").notNull(),
  /** When the code was used (ISO, UTC). `null`: still available. */
  used_on: text("used_on"),
  /** The account created with it. Set to `null` if that account is deleted. */
  used_by: text("used_by").references(() => user.id, { onDelete: "set null" }),
})

/** The code from a request's cookies, or `undefined`. */
export function signupCodeFromHeaders(headers: Headers | undefined): string | undefined {
  const cookie = headers?.get("cookie")
  if (!cookie) return undefined
  for (const part of cookie.split(";")) {
    const [name, ...value] = part.trim().split("=")
    if (name === SIGNUP_CODE_COOKIE) {
      let code: string
      try {
        code = decodeURIComponent(value.join("="))
      } catch {
        return undefined
      }
      code = code.trim()
      return code && code.length <= 200 ? code : undefined
    }
  }
  return undefined
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any

const inWindow = (at: string) =>
  and(
    isNull(signupCodes.used_on),
    sql`unixepoch(${signupCodes.valid_from}) <= unixepoch(${at})`,
    sql`unixepoch(${signupCodes.valid_until}) >= unixepoch(${at})`
  )

/** Whether the code exists, is unused and is inside its window. Changes nothing. */
export async function isSignupCodeValid(db: Db, code: string | undefined, now = new Date()): Promise<boolean> {
  if (!code) return false
  const rows = await db
    .select({ code: signupCodes.code })
    .from(signupCodes)
    .where(and(eq(signupCodes.code, code), inWindow(now.toISOString())))
  return rows.length === 1
}

/**
 * Marks the code used by this account (`used_on` and `used_by` together), once
 * the account exists. One UPDATE that only matches an unused code inside its
 * window, so two sign-ups with the same code cannot both succeed. Returns
 * whether this call got it.
 */
export async function claimSignupCode(db: Db, code: string | undefined, userId: string, now = new Date()): Promise<boolean> {
  if (!code) return false
  const at = now.toISOString()
  const rows = await db
    .update(signupCodes)
    .set({ used_on: at, used_by: userId })
    .where(and(eq(signupCodes.code, code), inWindow(at)))
    .returning({ code: signupCodes.code })
  return rows.length === 1
}
