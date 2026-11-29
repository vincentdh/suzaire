import assert from "node:assert/strict"
import { after, beforeEach, describe, it } from "node:test"

import type { Ctx } from "../lib/context.ts"
import type { ErrorCode } from "../lib/errors.ts"
import { nodeCtx } from "../lib/node-db.ts"
import {
  addNote,
  countBlocked,
  countOffers,
  createOffer,
  deleteOffer,
  getOffer,
  listEvents,
  listEventsByOffer,
  listOffers,
  OfferError,
  setStatus,
  statusCounts,
  updateOffer,
} from "../lib/offers.ts"
import { offerEvents, offers } from "../lib/schema.ts"
import { createTestDb } from "./helpers.ts"

const testDb = createTestDb()
after(() => testDb.cleanup())

const alice: Ctx = { ...nodeCtx("human"), userId: "alice" }
const bob: Ctx = { ...nodeCtx("human"), userId: "bob" }

async function reset() {
  await alice.db.delete(offerEvents)
  await alice.db.delete(offers)
}

async function assertOfferError(promise: Promise<unknown>, code: ErrorCode) {
  await assert.rejects(promise, (error: unknown) => error instanceof OfferError && error.code === code)
}

describe("isolation: a user never sees or touches another user's offers", () => {
  let offerId: number

  beforeEach(async () => {
    await reset()
    const offer = await createOffer(alice, {
      employer: "Acme",
      title: "Backend developer",
      status: "to_apply",
      blocker: "Video to record",
    })
    offerId = offer.id
    await addNote(alice, offerId, "Secret note")
    await createOffer(alice, { employer: "Globex", status: "new" })
  })

  it("listOffers, search and filters return nothing for another user", async () => {
    assert.deepEqual(await listOffers(bob), [])
    assert.deepEqual(await listOffers(bob, { q: "Acme" }), [])
    assert.deepEqual(await listOffers(bob, { q: `#${offerId}` }), [])
    assert.deepEqual(await listOffers(bob, { q: "Secret" }), [])
    assert.deepEqual(await listOffers(bob, { blocked: true }), [])
    assert.deepEqual(await listOffers(bob, { status: "to_apply" }), [])
  })

  it("counts never include another user's offers", async () => {
    const counts = await statusCounts(bob)
    assert.ok(Object.values(counts).every((n) => n === 0))
    assert.equal(await countBlocked(bob), 0)
    assert.equal(await countOffers(bob), 0)
    // Sanity check: alice does see her own offers.
    assert.equal(await countOffers(alice), 2)
    assert.equal(await countBlocked(alice), 1)
  })

  it("getOffer returns null for another user's offer", async () => {
    assert.equal(await getOffer(bob, offerId), null)
    assert.notEqual(await getOffer(alice, offerId), null)
  })

  it("the history of another user's offer is empty", async () => {
    assert.deepEqual(await listEvents(bob, offerId), [])
    assert.deepEqual(await listEventsByOffer(bob, [offerId]), { [offerId]: [] })
    assert.ok((await listEvents(alice, offerId)).length > 0)
  })

  it("updateOffer cannot change another user's offer", async () => {
    await assertOfferError(updateOffer(bob, offerId, { employer: "Hacked" }), "offer_not_found")
    await assertOfferError(updateOffer(bob, offerId, { blocker: null }), "offer_not_found")
    const offer = await getOffer(alice, offerId)
    assert.equal(offer?.employer, "Acme")
    assert.equal(offer?.blocker, "Video to record")
  })

  it("setStatus cannot change another user's offer", async () => {
    await assertOfferError(setStatus(bob, offerId, "rejected_human", "Not mine"), "offer_not_found")
    assert.equal((await getOffer(alice, offerId))?.status, "to_apply")
  })

  it("addNote cannot write into another user's offer history", async () => {
    const before = (await listEvents(alice, offerId)).length
    await assertOfferError(addNote(bob, offerId, "Intruder"), "offer_not_found")
    assert.equal((await listEvents(alice, offerId)).length, before)
  })

  it("deleteOffer cannot delete another user's offer", async () => {
    await deleteOffer(bob, offerId)
    assert.notEqual(await getOffer(alice, offerId), null)
    assert.equal(await countOffers(alice), 2)
  })

  it("offers created by another user stay invisible to alice", async () => {
    await createOffer(bob, { employer: "Bob Co", status: "new", blocker: "Bob's task" })
    assert.equal(await countOffers(alice), 2)
    assert.equal(await countBlocked(alice), 1)
    assert.deepEqual(
      (await listOffers(alice, { q: "Bob" })).map((o) => o.employer),
      []
    )
    assert.equal(await countOffers(bob), 1)
  })
})
