import assert from "node:assert/strict"
import { after, beforeEach, describe, it } from "node:test"

import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"

import type { Ctx } from "../lib/context.ts"
import { downloadResponse, errorResponse, uploadResponse } from "../lib/document-http.ts"
import {
  contentDisposition,
  deleteCoverLetter,
  getCoverLetter,
  getCoverLetterContent,
  MAX_DOCUMENT_BYTES,
  putCoverLetter,
  readLimited,
  sanitizeFilename,
  validateDocument,
} from "../lib/documents.ts"
import type { ErrorCode } from "../lib/errors.ts"
import { nodeCtx } from "../lib/node-db.ts"
import { createOffer, deleteOffer, listEvents, OfferError } from "../lib/offers.ts"
import { documents } from "../lib/schema.ts"
import { signToken, verifyToken } from "../lib/signed-url.ts"
import { registerTools } from "../mcp/tools.ts"
import { createTestDb } from "./helpers.ts"
import { docx, FakeBucket, odt, pdf, zip } from "./zip.ts"

const testDb = createTestDb()
after(() => testDb.cleanup())

const bucket = new FakeBucket()
const alice: Ctx = { ...nodeCtx("human"), userId: "alice", docs: bucket }
const bob: Ctx = { ...nodeCtx("human"), userId: "bob", docs: bucket }
const SECRET = "test-secret-".padEnd(40, "x")
const BASE = "http://localhost:3000"

async function assertCode(promise: Promise<unknown>, code: ErrorCode) {
  await assert.rejects(promise, (e: unknown) => e instanceof OfferError && e.code === code)
}
const rows = () => alice.db.select().from(documents)

let offerId: number
beforeEach(async () => {
  await alice.db.delete(documents)
  bucket.objects.clear()
  bucket.failPut = false
  offerId = (await createOffer(alice, { employer: "Acme" })).id
})

describe("validation", () => {
  it("accepts the three formats and takes the type from our own table", () => {
    assert.equal(validateDocument("a.pdf", pdf()).contentType, "application/pdf")
    assert.equal(validateDocument("a.ODT", odt()).contentType, "application/vnd.oasis.opendocument.text")
    assert.equal(
      validateDocument("a.docx", docx()).contentType,
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
  })

  it("refuses an extension that is not accepted, an empty file and an oversized one", () => {
    assert.throws(() => validateDocument("a.exe", pdf()), { code: "document_type_unsupported" })
    assert.throws(() => validateDocument("noext", pdf()), { code: "document_type_unsupported" })
    assert.throws(() => validateDocument("a.pdf", new Uint8Array(0)), { code: "document_empty" })
    const big = pdf()
    const huge = new Uint8Array(MAX_DOCUMENT_BYTES + 1)
    huge.set(big)
    assert.throws(() => validateDocument("a.pdf", huge), { code: "document_too_large" })
    const exact = new Uint8Array(MAX_DOCUMENT_BYTES)
    exact.set(big)
    assert.equal(validateDocument("a.pdf", exact).format, "pdf")
  })

  it("checks the content, not only the extension", () => {
    assert.throws(() => validateDocument("a.pdf", new TextEncoder().encode("hello")), { code: "document_invalid" })
    assert.throws(() => validateDocument("a.pdf", docx()), { code: "document_invalid" })
    assert.throws(() => validateDocument("a.docx", pdf()), { code: "document_invalid" })
    assert.throws(() => validateDocument("a.odt", docx()), { code: "document_invalid" }) // no mimetype entry
    assert.throws(() => validateDocument("a.docx", odt()), { code: "document_invalid" }) // no word/document.xml
    assert.throws(
      () => validateDocument("a.odt", zip([["mimetype", "application/vnd.oasis.opendocument.spreadsheet"]])),
      { code: "document_invalid" }
    )
    // PK header but not a zip (no central directory)
    assert.throws(() => validateDocument("a.docx", Uint8Array.from([0x50, 0x4b, 3, 4, 1, 2, 3])), { code: "document_invalid" })
    // truncated zip
    assert.throws(() => validateDocument("a.docx", docx().slice(0, 40)), { code: "document_invalid" })
  })

  it("sanitizes the display name", () => {
    assert.equal(sanitizeFilename("../../etc/pa\"ss\r\nwd.pdf", "pdf"), "passwd.pdf")
    assert.equal(sanitizeFilename("C:\\x\\Lettre; é.DOCX", "docx"), "Lettre é.docx")
    assert.equal(sanitizeFilename(".pdf", "pdf"), "cover-letter.pdf")
    assert.ok(sanitizeFilename("a".repeat(500) + ".odt", "odt").length <= 100)
    assert.doesNotMatch(contentDisposition("é\"x.pdf"), /[^\x20-\x7e]/)
  })

  it("readLimited refuses a declared or streamed size over the limit without reading it all", async () => {
    await assertCode(readLimited(null, String(MAX_DOCUMENT_BYTES + 1)), "document_too_large")
    let pulled = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++
        controller.enqueue(new Uint8Array(1024 * 1024))
      },
    })
    await assertCode(readLimited(stream, null), "document_too_large")
    assert.ok(pulled <= 12, `pulled ${pulled} chunks`)
  })
})

describe("storage", () => {
  it("stores one letter per offer; a new one replaces it and deletes the old object", async () => {
    const first = await putCoverLetter(alice, offerId, { filename: "one.pdf", bytes: pdf("1") })
    assert.equal(first.replaced, false)
    assert.equal(bucket.objects.size, 1)
    const [row1] = await rows()
    assert.match(row1.r2_key, new RegExp(`^alice/${offerId}/cover_letter/[0-9a-f-]{36}$`))
    assert.ok(!row1.r2_key.includes("one"), "key is not built from the filename")

    const second = await putCoverLetter(alice, offerId, { filename: "two.odt", bytes: odt() })
    assert.equal(second.replaced, true)
    assert.equal((await rows()).length, 1)
    assert.equal(bucket.objects.size, 1, "no orphan")
    assert.deepEqual([...bucket.objects.keys()], [(await rows())[0].r2_key])
    assert.equal((await getCoverLetter(alice, offerId))?.filename, "two.odt")
    const { bytes } = await getCoverLetterContent(alice, offerId)
    assert.deepEqual(bytes, odt())
    assert.equal(bucket.objects.get((await rows())[0].r2_key)?.contentType, "application/vnd.oasis.opendocument.text")
  })

  it("logs letter_added, letter_replaced and letter_removed", async () => {
    await putCoverLetter(alice, offerId, { filename: "a.pdf", bytes: pdf() })
    await putCoverLetter(alice, offerId, { filename: "b.pdf", bytes: pdf("2") })
    await deleteCoverLetter(alice, offerId)
    const events = (await listEvents(alice, offerId)).filter((e) => e.kind.startsWith("letter_"))
    assert.deepEqual(
      events.map((e) => [e.kind, (e.data as { filename: string }).filename]),
      [["letter_added", "a.pdf"], ["letter_replaced", "b.pdf"], ["letter_removed", "b.pdf"]]
    )
    assert.equal(bucket.objects.size, 0)
    assert.equal(await getCoverLetter(alice, offerId), null)
    await assertCode(deleteCoverLetter(alice, offerId), "document_not_found")
  })

  it("rejects an invalid file without touching R2 or the existing letter", async () => {
    await putCoverLetter(alice, offerId, { filename: "a.pdf", bytes: pdf() })
    await assertCode(putCoverLetter(alice, offerId, { filename: "b.pdf", bytes: new Uint8Array([1, 2, 3]) }), "document_invalid")
    assert.equal(bucket.objects.size, 1)
    assert.equal((await getCoverLetter(alice, offerId))?.filename, "a.pdf")
  })

  it("leaves no orphan and keeps the old letter when the upload or the database write fails", async () => {
    await putCoverLetter(alice, offerId, { filename: "a.pdf", bytes: pdf() })
    bucket.failPut = true
    await assert.rejects(putCoverLetter(alice, offerId, { filename: "b.pdf", bytes: pdf("2") }))
    bucket.failPut = false
    assert.equal(bucket.objects.size, 1)
    assert.equal((await getCoverLetter(alice, offerId))?.filename, "a.pdf")

    // The batch fails (offer vanished behind our back): the new object is deleted again.
    const failing: Ctx = {
      ...alice,
      db: new Proxy(alice.db, {
        get: (target, prop, receiver) =>
          prop === "batch" ? async () => { throw new Error("D1 down") } : Reflect.get(target, prop, receiver),
      }),
    }
    await assert.rejects(putCoverLetter(failing, offerId, { filename: "c.pdf", bytes: pdf("3") }), /D1 down/)
    assert.equal(bucket.objects.size, 1)
    assert.equal((await getCoverLetter(alice, offerId))?.filename, "a.pdf")
  })

  it("deleting an offer deletes its R2 object", async () => {
    await putCoverLetter(alice, offerId, { filename: "a.pdf", bytes: pdf() })
    const other = (await createOffer(alice, { employer: "Globex" })).id
    await putCoverLetter(alice, other, { filename: "g.pdf", bytes: pdf("g") })
    await deleteOffer(alice, offerId)
    assert.equal(bucket.objects.size, 1)
    assert.equal((await rows()).length, 1)
    assert.equal(await getCoverLetter(alice, offerId), null)
  })

  it("deleteOffer refuses to leave a stored file behind when there is no bucket", async () => {
    await putCoverLetter(alice, offerId, { filename: "a.pdf", bytes: pdf() })
    await assertCode(deleteOffer({ ...alice, docs: undefined }, offerId), "storage_unavailable")
    assert.equal((await rows()).length, 1)
  })
})

describe("isolation between users", () => {
  it("another user cannot read, replace or delete a letter", async () => {
    await putCoverLetter(alice, offerId, { filename: "a.pdf", bytes: pdf("secret") })
    assert.equal(await getCoverLetter(bob, offerId), null)
    await assertCode(getCoverLetterContent(bob, offerId), "document_not_found")
    await assertCode(putCoverLetter(bob, offerId, { filename: "evil.pdf", bytes: pdf("evil") }), "offer_not_found")
    await assertCode(deleteCoverLetter(bob, offerId), "document_not_found")
    await deleteOffer(bob, offerId) // not bob's offer: deletes nothing
    assert.ok(await getCoverLetter(alice, offerId))
    assert.equal(bucket.objects.size, 1)
    assert.equal((await getCoverLetter(alice, offerId))?.filename, "a.pdf")
  })

  it("the HTTP helpers answer 404 for another user's letter", async () => {
    await putCoverLetter(alice, offerId, { filename: "a.pdf", bytes: pdf() })
    const res = await downloadResponse(alice, offerId)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get("x-content-type-options"), "nosniff")
    assert.equal(res.headers.get("content-type"), "application/pdf")
    assert.match(res.headers.get("content-disposition") ?? "", /^attachment; filename="a\.pdf"/)
    const denied = await downloadResponse(bob, offerId).catch(errorResponse)
    assert.equal(denied.status, 404)
  })

  it("an upload over the limit gets 413 and stores nothing", async () => {
    const request = new Request("http://x/upload", { method: "PUT", body: new Uint8Array(MAX_DOCUMENT_BYTES + 1) })
    const res = await uploadResponse(alice, request, offerId, "a.pdf").catch(errorResponse)
    assert.equal(res.status, 413)
    assert.equal(bucket.objects.size, 0)
    const ok = await uploadResponse(alice, new Request("http://x/upload", { method: "PUT", body: pdf() }), offerId, "a.pdf")
    assert.equal(ok.status, 201)
  })
})

describe("signed URLs", () => {
  const claims = { u: "alice", o: 1, action: "download" } as const

  it("verifies a genuine token", async () => {
    const { token } = await signToken(SECRET, claims, 1000)
    const v = await verifyToken(SECRET, token, { action: "download", offerId: 1 }, 1100)
    assert.equal(v.u, "alice")
  })

  it("refuses an expired token (10 minutes), another action, another offer", async () => {
    const { token } = await signToken(SECRET, claims, 1000)
    await assertCode(verifyToken(SECRET, token, { action: "download", offerId: 1 }, 1000 + 600), "signed_url_expired")
    await assertCode(verifyToken(SECRET, token, { action: "upload", offerId: 1 }, 1100), "signed_url_invalid")
    await assertCode(verifyToken(SECRET, token, { action: "download", offerId: 2 }, 1100), "signed_url_invalid")
  })

  it("refuses a tampered token, another secret and garbage", async () => {
    const { token } = await signToken(SECRET, claims, 1000)
    const [body, sig] = token.split(".")
    const forged = Buffer.from(JSON.stringify({ ...claims, u: "bob", e: 5000 })).toString("base64url")
    for (const bad of [`${forged}.${sig}`, `${body}.${sig.slice(0, -2)}AA`, `${body}`, "", "a.b.c", `${body}.!!!`]) {
      await assertCode(verifyToken(SECRET, bad, { action: "download", offerId: 1 }, 1100), "signed_url_invalid")
    }
    await assertCode(verifyToken("other-secret".padEnd(40, "y"), token, { action: "download", offerId: 1 }, 1100), "signed_url_invalid")
    await assertCode(verifyToken(SECRET, null, { action: "download", offerId: 1 }, 1100), "signed_url_invalid")
  })

  it("the key is not the raw secret (a token signed with it directly does not verify)", async () => {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
    const body = Buffer.from(JSON.stringify({ ...claims, e: 5000 })).toString("base64url")
    const sig = Buffer.from(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body))).toString("base64url")
    await assertCode(verifyToken(SECRET, `${body}.${sig}`, { action: "download", offerId: 1 }, 1100), "signed_url_invalid")
  })
})

describe("MCP tools", () => {
  async function connect(ctx: Ctx) {
    const server = new McpServer({ name: "t", version: "0" })
    registerTools(server, ctx, { signing: { secret: SECRET, baseURL: BASE } })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client = new Client({ name: "c", version: "0" })
    await client.connect(b)
    return async (name: string, args: Record<string, unknown>) => {
      const res = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean }
      return { error: res.isError === true, text: res.content[0].text }
    }
  }

  it("upload URL, then download URL, then delete; the URLs are for that user, offer and action", async () => {
    const aliceAi: Ctx = { ...alice, actor: "ai" }
    const call = await connect(aliceAi)
    const up = await call("request_cover_letter_upload", { offer_id: offerId, filename: "../Lettre.pdf" })
    assert.equal(up.error, false)
    const upload = JSON.parse(up.text)
    assert.equal(upload.filename, "Lettre.pdf")
    assert.equal(upload.max_bytes, MAX_DOCUMENT_BYTES)
    assert.match(upload.upload_url, new RegExp(`^${BASE}/api/offers/${offerId}/cover-letter/signed\\?token=`))
    const token = new URL(upload.upload_url).searchParams.get("token")
    const claims = await verifyToken(SECRET, token, { action: "upload", offerId })
    assert.equal(claims.u, "alice")
    assert.equal(claims.f, "Lettre.pdf")
    // the token is an upload token: it is no download token, and not for another offer
    await assertCode(verifyToken(SECRET, token, { action: "download", offerId }), "signed_url_invalid")
    await assertCode(verifyToken(SECRET, token, { action: "upload", offerId: offerId + 1 }), "signed_url_invalid")

    // What the signed endpoint does with it:
    const res = await uploadResponse({ ...alice, actor: "ai" }, new Request(upload.upload_url, { method: "PUT", body: pdf() }), offerId, claims.f!)
    assert.equal(res.status, 201)
    assert.equal((await listEvents(alice, offerId)).at(-1)?.actor, "ai")

    const got = JSON.parse((await call("get_cover_letter", { offer_id: offerId })).text)
    assert.equal(got.cover_letter.filename, "Lettre.pdf")
    const dl = new URL(got.cover_letter.download_url)
    await verifyToken(SECRET, dl.searchParams.get("token"), { action: "download", offerId })

    assert.equal(JSON.parse((await call("delete_cover_letter", { offer_id: offerId })).text).deleted, true)
    assert.equal(JSON.parse((await call("get_cover_letter", { offer_id: offerId })).text).cover_letter, null)
    assert.equal(bucket.objects.size, 0)
  })

  it("refuses another user's offer and a bad extension; the URL signed for alice names alice", async () => {
    const callBob = await connect({ ...bob, actor: "ai" })
    for (const [name, args] of [
      ["get_cover_letter", { offer_id: offerId }],
      ["request_cover_letter_upload", { offer_id: offerId, filename: "a.pdf" }],
      ["delete_cover_letter", { offer_id: offerId }],
    ] as const) {
      const r = await callBob(name, args)
      assert.equal(r.error, true, name)
      assert.match(r.text, /Offer not found/)
    }
    const callAlice = await connect({ ...alice, actor: "ai" })
    assert.match((await callAlice("request_cover_letter_upload", { offer_id: offerId, filename: "a.exe" })).text, /Unsupported file type/)
    // A token minted for alice carries alice, whoever uses it.
    const minted = JSON.parse((await callAlice("request_cover_letter_upload", { offer_id: offerId, filename: "a.pdf" })).text)
    const token = new URL(minted.upload_url).searchParams.get("token")
    assert.equal((await verifyToken(SECRET, token, { action: "upload", offerId })).u, "alice")
  })
})
