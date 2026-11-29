import assert from "node:assert/strict"
import { after, beforeEach, describe, it } from "node:test"

import type { Ctx } from "../lib/context.ts"
import { nodeCtx } from "../lib/node-db.ts"
import {
  addNote,
  createOffer,
  listEvents,
  type OfferEvent,
  setStatus,
  updateOffer,
} from "../lib/offers.ts"
import { offerEvents, offers } from "../lib/schema.ts"
import { createTestDb } from "./helpers.ts"

const testDb = createTestDb()
after(() => testDb.cleanup())

const human: Ctx = { ...nodeCtx("human"), userId: "local" }
const ai: Ctx = { ...nodeCtx("ai"), userId: "local" }

/** Kind, payload and actor only: timestamps and ids are checked elsewhere. */
const shape = (events: OfferEvent[]) => events.map(({ kind, data, actor }) => ({ kind, data, actor }))

describe("structured history events", () => {
  beforeEach(async () => {
    await human.db.delete(offerEvents)
    await human.db.delete(offers)
  })

  it("creation writes a created event with the status and the actor", async () => {
    const offer = await createOffer(human, { employer: "Acme" })
    assert.deepEqual(shape(await listEvents(human, offer.id)), [
      { kind: "created", data: { status: "new" }, actor: "human" },
    ])
  })

  it("the AI actor is recorded on the events it writes", async () => {
    const offer = await createOffer(ai, { employer: "Acme", status: "rejected_ai" })
    const events = await listEvents(ai, offer.id)
    assert.deepEqual(shape(events), [
      { kind: "created", data: { status: "rejected_ai" }, actor: "ai" },
    ])
  })

  it("a status change writes a status event with from and to", async () => {
    const offer = await createOffer(human, { employer: "Acme" })
    await updateOffer(human, offer.id, { status: "to_review" })
    const events = await listEvents(human, offer.id)
    assert.deepEqual(shape(events).at(-1), {
      kind: "status",
      data: { from: "new", to: "to_review" },
      actor: "human",
    })
  })

  it("moving to sent without a date writes sent_set with today's date", async () => {
    const offer = await createOffer(human, { employer: "Acme", status: "ready" })
    const sent = await updateOffer(human, offer.id, { status: "sent" })
    assert.match(sent.sent_at ?? "", /^\d{4}-\d{2}-\d{2}$/)
    assert.deepEqual(shape(await listEvents(human, offer.id)).slice(-2), [
      { kind: "status", data: { from: "ready", to: "sent" }, actor: "human" },
      { kind: "sent_set", data: { date: sent.sent_at }, actor: "human" },
    ])
  })

  it("setting and clearing the sent date writes sent_set then sent_cleared", async () => {
    const offer = await createOffer(human, { employer: "Acme" })
    await updateOffer(human, offer.id, { sent_at: "2026-03-01" })
    await updateOffer(human, offer.id, { sent_at: null })
    assert.deepEqual(shape(await listEvents(human, offer.id)).slice(1), [
      { kind: "sent_set", data: { date: "2026-03-01" }, actor: "human" },
      { kind: "sent_cleared", data: {}, actor: "human" },
    ])
  })

  it("setting and lifting a blocker writes blocker_set then blocker_lifted", async () => {
    const offer = await createOffer(human, { employer: "Acme" })
    await updateOffer(human, offer.id, { blocker: "Video application to record" })
    await updateOffer(human, offer.id, { blocker: "" })
    assert.deepEqual(shape(await listEvents(human, offer.id)).slice(1), [
      { kind: "blocker_set", data: { blocker: "Video application to record" }, actor: "human" },
      { kind: "blocker_lifted", data: {}, actor: "human" },
    ])
  })

  it("a rejection reason is a reason event after the status event", async () => {
    const offer = await createOffer(human, { employer: "Acme" })
    await setStatus(human, offer.id, "declined", "  Role closed  ")
    const events = shape(await listEvents(human, offer.id))
    assert.deepEqual(events.slice(-2), [
      { kind: "status", data: { from: "new", to: "declined" }, actor: "human" },
      { kind: "reason", data: { body: "Role closed" }, actor: "human" },
    ])
  })

  it("a blank reason writes no reason event", async () => {
    const offer = await createOffer(human, { employer: "Acme" })
    await setStatus(human, offer.id, "rejected_human", "   ")
    const kinds = (await listEvents(human, offer.id)).map((e) => e.kind)
    assert.deepEqual(kinds, ["created", "status"])
  })

  it("other field changes write one fields event listing the columns", async () => {
    const offer = await createOffer(human, { employer: "Acme" })
    await updateOffer(human, offer.id, { employer: "Acme Inc", notes: "Call on Monday" })
    assert.deepEqual(shape(await listEvents(human, offer.id)).slice(1), [
      { kind: "fields", data: { fields: ["employer", "notes"] }, actor: "human" },
    ])
  })

  it("a change to the same values writes no event", async () => {
    const offer = await createOffer(human, { employer: "Acme", title: "Dev" })
    await updateOffer(human, offer.id, { title: "Dev", status: "new" })
    assert.equal((await listEvents(human, offer.id)).length, 1)
  })

  it("a note is trimmed and writes a note event", async () => {
    const offer = await createOffer(human, { employer: "Acme" })
    await addNote(human, offer.id, "  Recruiter answered  ")
    assert.deepEqual(shape(await listEvents(human, offer.id)).at(-1), {
      kind: "note",
      data: { body: "Recruiter answered" },
      actor: "human",
    })
  })

  it("the history is returned oldest first", async () => {
    const offer = await createOffer(human, { employer: "Acme" })
    await addNote(human, offer.id, "First")
    await addNote(human, offer.id, "Second")
    const events = await listEvents(human, offer.id)
    assert.deepEqual(
      events.map((e) => e.id),
      [...events.map((e) => e.id)].sort((a, b) => a - b)
    )
    assert.deepEqual(
      events.filter((e) => e.kind === "note").map((e) => (e.kind === "note" ? e.data.body : "")),
      ["First", "Second"]
    )
  })
})
