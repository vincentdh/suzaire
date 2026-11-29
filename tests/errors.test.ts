import assert from "node:assert/strict"
import { after, beforeEach, describe, it } from "node:test"

import type { StatusCode } from "../lib/constants.ts"
import type { Ctx } from "../lib/context.ts"
import { nodeCtx } from "../lib/node-db.ts"
import { addNote, createOffer, OfferError, setStatus, updateOffer } from "../lib/offers.ts"
import { offerEvents, offers } from "../lib/schema.ts"
import { createTestDb } from "./helpers.ts"

const testDb = createTestDb()
after(() => testDb.cleanup())

const ctx: Ctx = { ...nodeCtx("human"), userId: "local" }

async function expectError(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    assert.ok(error instanceof OfferError, `expected an OfferError, got ${String(error)}`)
    return error
  }
  assert.fail("expected the call to throw")
}

describe("library errors are codes with params", () => {
  beforeEach(async () => {
    await ctx.db.delete(offerEvents)
    await ctx.db.delete(offers)
  })

  it("createOffer without an employer throws employer_required", async () => {
    const error = await expectError(createOffer(ctx, { employer: "   " }))
    assert.equal(error.code, "employer_required")
    assert.deepEqual(error.params, {})
    assert.equal(error.message, "The employer is required.")
  })

  it("createOffer with an unknown status throws unknown_status with the status", async () => {
    const error = await expectError(createOffer(ctx, { employer: "Acme", status: "bogus" as StatusCode }))
    assert.equal(error.code, "unknown_status")
    assert.deepEqual(error.params, { status: "bogus" })
    assert.equal(error.message, "Unknown status: bogus")
  })

  it("updateOffer with an unknown status throws unknown_status", async () => {
    const offer = await createOffer(ctx, { employer: "Acme" })
    const error = await expectError(updateOffer(ctx, offer.id, { status: "nope" as StatusCode }))
    assert.equal(error.code, "unknown_status")
    assert.deepEqual(error.params, { status: "nope" })
  })

  it("updateOffer with an empty employer throws employer_required", async () => {
    const offer = await createOffer(ctx, { employer: "Acme" })
    const error = await expectError(updateOffer(ctx, offer.id, { employer: "" }))
    assert.equal(error.code, "employer_required")
  })

  it("updateOffer on a missing offer throws offer_not_found with the id", async () => {
    const error = await expectError(updateOffer(ctx, 999999, { title: "x" }))
    assert.equal(error.code, "offer_not_found")
    assert.deepEqual(error.params, { id: 999999 })
    assert.equal(error.message, "Offer not found: 999999")
  })

  it("setStatus on a missing offer goes through updateOffer and throws offer_not_found", async () => {
    const error = await expectError(setStatus(ctx, 999999, "declined", "Reason"))
    assert.equal(error.code, "offer_not_found")
  })

  it("addNote with a blank body throws note_empty", async () => {
    const offer = await createOffer(ctx, { employer: "Acme" })
    const error = await expectError(addNote(ctx, offer.id, "   "))
    assert.equal(error.code, "note_empty")
    assert.equal(error.message, "The note is empty.")
  })

  it("addNote on a missing offer throws offer_not_found", async () => {
    const error = await expectError(addNote(ctx, 999999, "Hello"))
    assert.equal(error.code, "offer_not_found")
    assert.deepEqual(error.params, { id: 999999 })
  })
})
