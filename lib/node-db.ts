import { existsSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"

import { drizzle } from "drizzle-orm/sqlite-proxy"

import type { Actor } from "./constants.ts"
import { DEFAULT_TIME_ZONE, DEFAULT_USER_ID, type Ctx } from "./context.ts"
import * as schema from "./schema.ts"

// Node-only (scripts and tests).
// Never import from code that runs on a Worker. Erasable TS only, relative imports with .ts.
// Opens the local D1 database that `wrangler` / `next dev` persist under .wrangler/state.

/** Project root: SUZAIRE_ROOT, or the current directory (Next.js runs from the root). */
export function projectRoot(): string {
  return process.env.SUZAIRE_ROOT ?? process.cwd()
}

/** SUZAIRE_DB, or the local D1 file created by `bun run db:migrate`. */
export function dbPath(): string {
  if (process.env.SUZAIRE_DB) return process.env.SUZAIRE_DB
  const dir = path.join(projectRoot(), ".wrangler", "state", "v3", "d1", "miniflare-D1DatabaseObject")
  // Miniflare names the file after a hash of the database id: take the most recently
  // used one if several exist (e.g. after the id changed), and never its metadata.sqlite.
  const file = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite")
        .sort((a, b) => statSync(path.join(dir, b)).mtimeMs - statSync(path.join(dir, a)).mtimeMs)[0]
    : undefined
  if (!file) {
    throw new Error("No local D1 database found. Run `bun run db:migrate` first (or set SUZAIRE_DB).")
  }
  return path.join(dir, file)
}

const globalForDb = globalThis as unknown as { __suzaireNodeDb?: DatabaseSync }

function openSqlite(): DatabaseSync {
  if (globalForDb.__suzaireNodeDb) return globalForDb.__suzaireNodeDb
  const sqlite = new DatabaseSync(dbPath())
  sqlite.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;")
  globalForDb.__suzaireNodeDb = sqlite
  return sqlite
}

type Method = "run" | "all" | "values" | "get"

function execute(sqlite: DatabaseSync, sql: string, params: unknown[], method: Method): { rows: unknown[] } {
  const stmt = sqlite.prepare(sql)
  const args = params as never[]
  if (method === "run") {
    stmt.run(...args)
    return { rows: [] }
  }
  stmt.setReturnArrays(true)
  if (method === "get") return { rows: (stmt.get(...args) as unknown[] | undefined) ?? [] }
  return { rows: stmt.all(...args) as unknown as unknown[][] }
}

/**
 * A Drizzle database over node:sqlite, with the same async API as D1, `batch()`
 * included: like D1, a batch runs its statements in order inside one
 * transaction, and a failing statement rolls the whole batch back.
 */
export function nodeDb(): Ctx["db"] {
  const sqlite = openSqlite()
  return drizzle(
    async (sql, params, method) => execute(sqlite, sql, params, method),
    async (queries) => {
      sqlite.exec("BEGIN IMMEDIATE")
      try {
        const results = queries.map((q) => execute(sqlite, q.sql, q.params, q.method))
        sqlite.exec("COMMIT")
        return results
      } catch (error) {
        sqlite.exec("ROLLBACK")
        throw error
      }
    },
    { schema }
  ) as unknown as Ctx["db"]
}

export function nodeCtx(actor: Actor): Ctx {
  return {
    db: nodeDb(),
    userId: process.env.SUZAIRE_USER_ID ?? DEFAULT_USER_ID,
    actor,
    timeZone: process.env.SUZAIRE_TZ ?? DEFAULT_TIME_ZONE,
  }
}
