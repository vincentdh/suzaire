import { mkdirSync } from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"

// Shared by Next.js and the MCP server: relative imports with .ts, erasable TS only.

const SCHEMA = `
CREATE TABLE IF NOT EXISTS offers (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  employer    TEXT NOT NULL,
  title       TEXT NOT NULL DEFAULT '',
  url         TEXT,
  source      TEXT,
  language    TEXT CHECK (language IN ('fr', 'en')),
  location    TEXT,
  work_mode   TEXT CHECK (work_mode IN ('remote', 'hybrid', 'onsite')),
  job_type    TEXT,
  salary_min  INTEGER,
  salary_max  INTEGER,
  status      TEXT NOT NULL DEFAULT 'new',
  seen_at     TEXT,
  updated_at  TEXT NOT NULL,
  folder      TEXT,
  notes       TEXT NOT NULL DEFAULT '',
  blocker     TEXT,
  sent_at     TEXT
);
CREATE INDEX IF NOT EXISTS offers_status ON offers (status);

CREATE TABLE IF NOT EXISTS offer_events (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  offer_id  INTEGER NOT NULL REFERENCES offers (id) ON DELETE CASCADE,
  at        TEXT NOT NULL,
  kind      TEXT NOT NULL CHECK (kind IN ('created', 'status', 'note', 'edit')),
  body      TEXT NOT NULL DEFAULT '',
  actor     TEXT CHECK (actor IN ('human', 'ai'))
);
CREATE INDEX IF NOT EXISTS offer_events_offer ON offer_events (offer_id);
`

/** Project root: SUZAIRE_ROOT, or the current directory (Next.js runs from the root). */
export function projectRoot(): string {
  return process.env.SUZAIRE_ROOT ?? process.cwd()
}

export function dbPath(): string {
  return process.env.SUZAIRE_DB ?? path.join(projectRoot(), "data", "suzaire.db")
}

const globalForDb = globalThis as unknown as { __suzaireDb?: DatabaseSync }

export function getDb(): DatabaseSync {
  if (globalForDb.__suzaireDb) return globalForDb.__suzaireDb
  const file = dbPath()
  mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;")
  db.exec(SCHEMA)
  globalForDb.__suzaireDb = db
  return db
}
