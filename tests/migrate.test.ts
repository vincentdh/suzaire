import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, describe, it } from "node:test"

import { sql } from "drizzle-orm"

import { DEFAULT_USER_ID } from "../lib/context.ts"
import { nodeCtx } from "../lib/node-db.ts"
import { countOffers, getOffer, listEvents, listOffers } from "../lib/offers.ts"
import { offerEvents } from "../lib/schema.ts"
import { convertEvent, migrate } from "../scripts/migrate-to-d1.ts"
import { createTestDb } from "./helpers.ts"

// Target: the local D1 file (empty, migrations applied). Source: a v0 database built below.
const target = createTestDb()
const oldDir = mkdtempSync(path.join(tmpdir(), "suzaire-old-"))
after(() => {
  target.cleanup()
  rmSync(oldDir, { recursive: true, force: true })
})

// Schema of the v0 database (lib/db.ts at commit ac86c5a), without the indexes.
const V0_SCHEMA = `
CREATE TABLE offers (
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
CREATE TABLE offer_events (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  offer_id  INTEGER NOT NULL REFERENCES offers (id) ON DELETE CASCADE,
  at        TEXT NOT NULL,
  kind      TEXT NOT NULL CHECK (kind IN ('created', 'status', 'note', 'edit')),
  body      TEXT NOT NULL DEFAULT '',
  actor     TEXT CHECK (actor IN ('human', 'ai'))
);
`

function buildOldDatabase(): string {
  const file = path.join(oldDir, "suzaire.db")
  const db = new DatabaseSync(file)
  db.exec(V0_SCHEMA)
  // Off so that the orphan event below can be written, as an old database may contain one.
  db.exec("PRAGMA foreign_keys = OFF")
  const insertOffer = db.prepare(
    `INSERT INTO offers (id, employer, title, language, work_mode, salary_min, salary_max, status,
                         seen_at, updated_at, notes, blocker, sent_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  insertOffer.run(5, "Acme", "Backend", "en", "remote", 80000, 95000, "to_apply", "2026-01-20", "2026-02-01", "", "Video to record", null)
  insertOffer.run(9, "Globex", "Data", "fr", "hybrid", null, null, "sent", null, "2026-03-02", "", null, "2026-03-02")
  insertOffer.run(12, "Initech", "QA", null, null, null, null, "rejected_human", null, "2026-03-05", "", null, null)

  const insertEvent = db.prepare("INSERT INTO offer_events (offer_id, at, kind, body, actor) VALUES (?, ?, ?, ?, ?)")
  const events: [number, string, string, string, string | null][] = [
    [5, "2026-01-20 09:00:00", "created", 'Added with status "New"', "human"],
    [5, "2026-01-21 10:00:00", "status", "New → To apply", "ai"],
    [5, "2026-01-21 10:01:00", "edit", "Blocker: Video to record", null],
    [5, "2026-01-22 10:00:00", "edit", "Blocker lifted", "human"],
    [9, "2026-03-01 08:00:00", "status", "To apply → Sent", "human"],
    [9, "2026-03-01 08:00:01", "edit", "Sent on 2026-03-02", "human"],
    [9, "2026-03-02 09:00:00", "note", "Reason: Team refocused", "human"],
    [9, "2026-03-03 09:00:00", "note", "Follow-up sent", "human"],
    [12, "2026-03-04 09:00:00", "edit", "Fields changed: title, notes", "human"],
    [12, "2026-03-04 09:01:00", "edit", "Sent date cleared", null],
    [12, "2026-03-05 09:00:00", "status", "Mystery → Rejected (human)", "human"],
    [12, "2026-03-05 09:01:00", "note", "Rejected by phone", null],
    [12, "2026-03-05 09:02:00", "edit", "Something odd", null],
    // Orphan: its offer is not in the old database.
    [77, "2026-03-05 09:03:00", "note", "Lost note", "human"],
  ]
  for (const row of events) insertEvent.run(...row)
  db.close()
  return file
}

const oldFile = buildOldDatabase()
const ctx = { ...nodeCtx("human"), userId: DEFAULT_USER_ID }

async function countEvents(): Promise<number> {
  const [{ n }] = await ctx.db.select({ n: sql<number>`count(*)` }).from(offerEvents)
  return Number(n)
}

const EXPECTED = {
  offers: 3,
  events: 13,
  legacy: 2,
  skipped: 1,
  kinds: {
    created: 1,
    status: 2,
    blocker_set: 1,
    blocker_lifted: 1,
    sent_set: 1,
    sent_cleared: 1,
    reason: 1,
    note: 2,
    fields: 1,
    legacy: 2,
  },
}

describe("convertEvent: v0 history to structured payloads", () => {
  const cases: [string, string, unknown][] = [
    ["created", 'Added with status "To review"', { kind: "created", data: { status: "to_review" } }],
    ["created", 'Added with status "Nope"', { kind: "legacy", data: { body: 'Added with status "Nope"' } }],
    ["status", "New → Rejected (AI)", { kind: "status", data: { from: "new", to: "rejected_ai" } }],
    ["status", "Mystery → Sent", { kind: "legacy", data: { body: "Mystery → Sent" } }],
    ["status", "no arrow here", { kind: "legacy", data: { body: "no arrow here" } }],
    ["note", "Reason: Too junior", { kind: "reason", data: { body: "Too junior" } }],
    ["note", "Plain note", { kind: "note", data: { body: "Plain note" } }],
    ["edit", "Blocker: Portfolio", { kind: "blocker_set", data: { blocker: "Portfolio" } }],
    ["edit", "Blocker: ", { kind: "legacy", data: { body: "Blocker: " } }],
    ["edit", "Blocker lifted", { kind: "blocker_lifted", data: {} }],
    ["edit", "Sent on 2026-03-02", { kind: "sent_set", data: { date: "2026-03-02" } }],
    ["edit", "Sent on next week", { kind: "legacy", data: { body: "Sent on next week" } }],
    ["edit", "Sent date cleared", { kind: "sent_cleared", data: {} }],
    ["edit", "Fields changed: title, notes", { kind: "fields", data: { fields: ["title", "notes"] } }],
    ["edit", "Whatever", { kind: "legacy", data: { body: "Whatever" } }],
    ["unknown-kind", "text", { kind: "legacy", data: { body: "text" } }],
  ]
  for (const [kind, body, expected] of cases) {
    it(`${kind}: ${JSON.stringify(body)}`, () => {
      assert.deepEqual(convertEvent(kind, body), expected)
    })
  }
})

describe("migrate: v0 database into the local D1 file", () => {
  it("copies the offers and converts the history", async () => {
    const summary = await migrate(ctx, oldFile)
    assert.deepEqual(summary, EXPECTED)
    assert.equal(await countOffers(ctx), 3)
    assert.equal(await countEvents(), 13)
  })

  it("keeps the offer ids and assigns the user", async () => {
    const ids = (await listOffers(ctx)).map((o) => o.id).sort((a, b) => a - b)
    assert.deepEqual(ids, [5, 9, 12])
    const offer = await getOffer(ctx, 5)
    assert.equal(offer?.blocker, "Video to record")
    assert.equal(offer?.employer, "Acme")
    assert.equal(offer?.salary_max, 95000)
  })

  it("keeps the actor where it was recorded and the order of the history", async () => {
    const events = await listEvents(ctx, 5)
    assert.deepEqual(
      events.map((e) => [e.kind, e.actor]),
      [
        ["created", "human"],
        ["status", "ai"],
        ["blocker_set", null],
        ["blocker_lifted", "human"],
      ]
    )
  })

  it("keeps unparseable history as legacy with its original text", async () => {
    const events = await listEvents(ctx, 12)
    const legacy = events.filter((e) => e.kind === "legacy").map((e) => (e.kind === "legacy" ? e.data.body : ""))
    assert.deepEqual(legacy, ["Mystery → Rejected (human)", "Something odd"])
  })

  it("refuses a non-empty target without --force and changes nothing", async () => {
    await assert.rejects(migrate(ctx, oldFile), /--force/)
    assert.equal(await countOffers(ctx), 3)
    assert.equal(await countEvents(), 13)
  })

  it("replaces the user's data with --force, without duplicating it", async () => {
    const summary = await migrate(ctx, oldFile, { force: true })
    assert.deepEqual(summary, EXPECTED)
    assert.equal(await countOffers(ctx), 3)
    assert.equal(await countEvents(), 13)
  })
})
