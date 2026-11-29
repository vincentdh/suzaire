import type { DrizzleD1Database } from "drizzle-orm/d1"
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core"

import type { Actor } from "./constants.ts"
import type * as schema from "./schema.ts"

// Shared by Next.js and the MCP server: relative imports with .ts, erasable TS only.

/**
 * Any async Drizzle SQLite database with `batch()`: D1 on Workers, or the
 * node:sqlite proxy in scripts and tests. A batch is the only way to write
 * atomically (D1 has no interactive transactions).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = BaseSQLiteDatabase<"async", any, typeof schema> & {
  batch: DrizzleD1Database<typeof schema>["batch"]
}

/** Everything a `lib/offers.ts` function needs. Built once per request (or per MCP call). */
export type Ctx = {
  db: Db
  /** Owner of the data: every query is filtered on it. */
  userId: string
  /** Who writes the history: "human" for the web UI, "ai" for the MCP server. */
  actor: Actor
  /** IANA time zone used for dates and times ("today", event timestamps). */
  timeZone: string
  /**
   * R2 bucket for documents (`env.DOCS` on the Worker; absent in scripts). Only
   * the document functions and `deleteOffer` use it; without it they throw
   * `storage_unavailable` rather than leave a stored file behind.
   */
  docs?: DocsBucket
}

/** The subset of the R2 bucket API we use (`R2Bucket` fits; tests use an in-memory fake). */
export type DocsBucket = {
  put(key: string, value: Uint8Array | ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>
  delete(key: string): Promise<void>
}

/** Owner of data created before accounts existed (see scripts/claim-local.ts); also the default in scripts and tests. */
export const DEFAULT_USER_ID = "local"
export const DEFAULT_TIME_ZONE = "America/Toronto"

/**
 * The canonical name of an IANA time zone ("America/Montreal", "UTC"), or null
 * when `value` is not one. Offsets such as "+05:00", which Intl also accepts,
 * are refused: a zone follows daylight saving time, an offset does not.
 */
export function canonicalTimeZone(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 64) return null
  if (!/^(?:UTC|GMT|[A-Za-z]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(value)) return null
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: value }).resolvedOptions().timeZone
  } catch {
    return null
  }
}
