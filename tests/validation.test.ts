import assert from "node:assert/strict"
import { after, beforeEach, describe, it } from "node:test"

import type { Ctx } from "../lib/context.ts"
import { nodeCtx } from "../lib/node-db.ts"
import { createOffer, listOffers, OfferError, updateOffer } from "../lib/offers.ts"
import { offerEvents, offers } from "../lib/schema.ts"
import { createTestDb } from "./helpers.ts"

const testDb = createTestDb()
after(() => testDb.cleanup())

const ctx: Ctx = { ...nodeCtx("human"), userId: "local" }

async function invalidField(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (error) {
    assert.ok(error instanceof OfferError)
    assert.equal(error.code, "invalid_field")
    return String(error.params.field)
  }
  assert.fail("expected the call to throw")
}

describe("field validation", () => {
  beforeEach(async () => {
    await ctx.db.delete(offerEvents)
    await ctx.db.delete(offers)
  })

  it("refuses a non-http(s) url", async () => {
    for (const url of ["javascript:alert(1)", "data:text/html,x", "not a url"]) {
      assert.equal(await invalidField(createOffer(ctx, { employer: "A", url })), "url")
    }
    const ok = await createOffer(ctx, { employer: "A", url: "https://example.com/job?id=1" })
    assert.equal(ok.url, "https://example.com/job?id=1")
  })

  it("refuses bad dates, language, work mode and oversized text", async () => {
    assert.equal(await invalidField(createOffer(ctx, { employer: "A", seen_at: "yesterday" })), "seen_at")
    assert.equal(await invalidField(createOffer(ctx, { employer: "A", sent_at: "2026-1-5" })), "sent_at")
    assert.equal(await invalidField(createOffer(ctx, { employer: "A", language: "de" as never })), "language")
    assert.equal(await invalidField(createOffer(ctx, { employer: "A", work_mode: "moon" as never })), "work_mode")
    assert.equal(await invalidField(createOffer(ctx, { employer: "A", notes: "x".repeat(10_001) })), "notes")
  })

  it("lets empty values clear optional fields", async () => {
    const o = await createOffer(ctx, { employer: "A", url: "https://example.com", sent_at: "2026-01-02" })
    const cleared = await updateOffer(ctx, o.id, { url: "", sent_at: "", language: "" as never })
    assert.equal(cleared.url, null)
    assert.equal(cleared.sent_at, null)
  })

  it("search treats % and _ literally", async () => {
    await createOffer(ctx, { employer: "100% Remote Inc" })
    await createOffer(ctx, { employer: "Acme" })
    assert.equal((await listOffers(ctx, { q: "100%" })).length, 1)
    assert.equal((await listOffers(ctx, { q: "%" })).length, 1)
    assert.equal((await listOffers(ctx, { q: "_" })).length, 0)
  })
})
