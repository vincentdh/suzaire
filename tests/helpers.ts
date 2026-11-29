import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "node:url"

// Test helpers: a throwaway SQLite file with the real Drizzle migrations applied.
// `node --test` runs each test file in its own process, so the connection cached
// by lib/node-db.ts is per file: call createTestDb() before the first nodeDb() call.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

/** Creates an empty database with `drizzle/*.sql` applied and points SUZAIRE_DB at it. */
export function createTestDb(): { file: string; cleanup: () => void } {
  const dir = mkdtempSync(path.join(tmpdir(), "suzaire-test-"))
  const file = path.join(dir, "suzaire.sqlite")
  const sqlite = new DatabaseSync(file)
  const migrations = readdirSync(path.join(root, "drizzle"))
    .filter((name) => name.endsWith(".sql"))
    .sort()
  for (const name of migrations) sqlite.exec(readFileSync(path.join(root, "drizzle", name), "utf8"))
  sqlite.close()
  process.env.SUZAIRE_DB = file
  return { file, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}
