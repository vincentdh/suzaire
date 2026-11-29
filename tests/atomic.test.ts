import assert from "node:assert/strict"
import { after, afterEach, describe, it } from "node:test"

import { sql } from "drizzle-orm"

import type { Ctx } from "../lib/context.ts"
import { nodeCtx } from "../lib/node-db.ts"
import { addNote, countOffers, createOffer, deleteOffer, getOffer, listEvents, setStatus, updateOffer } from "../lib/offers.ts"
import { createTestDb } from "./helpers.ts"

// Every write goes into one batch (D1 `batch()`, a transaction in the
// node:sqlite proxy): a failing statement must leave neither the offer change
// nor part of its history. A trigger makes one history insert fail.

const testDb = createTestDb()
after(() => testDb.cleanup())

const ctx: Ctx = { ...nodeCtx("human"), userId: "local" }

async function failEventsOf(kind: string) {
  await ctx.db.run(
    sql.raw(
      `CREATE TRIGGER fail_event BEFORE INSERT ON offer_events WHEN NEW.kind = '${kind}' BEGIN SELECT RAISE(ABORT, 'boom'); END`
    )
  )
}

describe("atomic writes", () => {
  afterEach(async () => {
    await ctx.db.run(sql`DROP TRIGGER IF EXISTS fail_event`)
  })

  it("createOffer gives the event the new offer's id", async () => {
    await createOffer(ctx, { employer: "First" })
    const offer = await createOffer(ctx, { employer: "Second", status: "to_review" })
    const events = await listEvents(ctx, offer.id)
    assert.deepEqual(
      events.map((e) => [e.offer_id, e.kind]),
      [[offer.id, "created"]]
    )
  })

  it("createOffer leaves no offer when its event fails", async () => {
    const before = await countOffers(ctx)
    await failEventsOf("created")
    await assert.rejects(createOffer(ctx, { employer: "Ghost" }))
    assert.equal(await countOffers(ctx), before)
  })

  it("updateOffer keeps the old values when an event fails", async () => {
    const offer = await createOffer(ctx, { employer: "Acme", title: "Dev" })
    await failEventsOf("fields")
    await assert.rejects(updateOffer(ctx, offer.id, { status: "to_review", title: "Lead" }))
    const after = await getOffer(ctx, offer.id)
    assert.equal(after?.status, "new")
    assert.equal(after?.title, "Dev")
    assert.deepEqual(
      (await listEvents(ctx, offer.id)).map((e) => e.kind),
      ["created"],
      "no partial history (the status event was in the same batch)"
    )
  })

  it("setStatus writes the status and the reason together", async () => {
    const offer = await createOffer(ctx, { employer: "Beta" })
    await failEventsOf("reason")
    await assert.rejects(setStatus(ctx, offer.id, "rejected_human", "Too far"))
    assert.equal((await getOffer(ctx, offer.id))?.status, "new")
    assert.deepEqual(
      (await listEvents(ctx, offer.id)).map((e) => e.kind),
      ["created"]
    )
  })

  it("addNote does not touch the offer when the note fails", async () => {
    const offer = await createOffer(ctx, { employer: "Gamma", updated_at: "2020-01-01" })
    await failEventsOf("note")
    await assert.rejects(addNote(ctx, offer.id, "Hello"))
    assert.equal((await getOffer(ctx, offer.id))?.updated_at, "2020-01-01")
  })

  it("deleteOffer removes the offer and its history", async () => {
    const offer = await createOffer(ctx, { employer: "Delta" })
    await addNote(ctx, offer.id, "Note")
    await deleteOffer(ctx, offer.id)
    assert.equal(await getOffer(ctx, offer.id), null)
    const [row] = await ctx.db.all<{ n: number }>(sql`select count(*) as n from offer_events where offer_id = ${offer.id}`)
    assert.equal(Number(Object.values(row)[0]), 0)
  })
})
