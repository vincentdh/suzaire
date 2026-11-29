import assert from "node:assert/strict"
import { after, beforeEach, describe, it } from "node:test"

import { eq } from "drizzle-orm"

import { deleteAccountData } from "../lib/account.ts"
import { createAuth } from "../lib/auth-config.ts"
import { account, session, user, verification } from "../lib/auth-schema.ts"
import type { Ctx } from "../lib/context.ts"
import { putCoverLetter } from "../lib/documents.ts"
import { nodeDb } from "../lib/node-db.ts"
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken } from "../lib/oauth-schema.ts"
import { addNote, createOffer, OfferError } from "../lib/offers.ts"
import { documents, offerEvents, offers } from "../lib/schema.ts"
import { createTestDb } from "./helpers.ts"
import { FakeBucket, pdf } from "./zip.ts"

// Account deletion: everything of user A goes (D1 rows and R2 objects), B keeps
// everything, a second deletion is harmless, a failed R2 delete changes nothing.

const testDb = createTestDb()
after(() => testDb.cleanup())

const BASE = "http://localhost:3000"
const PASSWORD = "correct horse battery"
const db = nodeDb()
const bucket = new FakeBucket()
const auth = createAuth({
  db,
  secret: "test-secret-".padEnd(40, "x"),
  baseURL: BASE,
  allowSignUp: true,
  rateLimit: false,
  docs: bucket,
})

async function call(path: string, json: unknown, cookie?: string): Promise<Response> {
  const headers = new Headers({ origin: BASE, "content-type": "application/json" })
  if (cookie) headers.set("cookie", cookie)
  return auth.handler(new Request(BASE + path, { method: "POST", headers, body: JSON.stringify(json) }))
}

async function signUp(email: string): Promise<{ cookie: string; userId: string }> {
  const res = await call("/api/auth/sign-up/email", { email, password: PASSWORD, name: email })
  assert.equal(res.status, 200, await res.clone().text())
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .find((c) => c.startsWith("better-auth.session_token="))
  assert.ok(cookie)
  return { cookie, userId: ((await res.json()) as { user: { id: string } }).user.id }
}

const ctxOf = (userId: string): Ctx => ({ db, userId, actor: "human", timeZone: "America/Toronto", docs: bucket })

/** Offers with history and a cover letter, OAuth rows and a verification row for one user. */
async function fill(userId: string, email: string) {
  const ctx = ctxOf(userId)
  const offer = await createOffer(ctx, { employer: `Employer of ${email}` })
  await addNote(ctx, offer.id, "a note")
  await putCoverLetter(ctx, offer.id, { filename: "letter.pdf", bytes: pdf() })
  await createOffer(ctx, { employer: "Second" })
  const clientId = `client-${userId}`
  const at = new Date()
  await db.insert(oauthClient).values({ id: clientId, clientId, userId, redirectUris: "[]" })
  await db.insert(oauthConsent).values({ id: `consent-${userId}`, clientId, userId, scopes: "offers" })
  await db.insert(oauthRefreshToken).values({ id: `rt-${userId}`, token: `rt-${userId}`, clientId, userId, scopes: "offers" })
  await db
    .insert(oauthAccessToken)
    .values({ id: `at-${userId}`, token: `at-${userId}`, clientId, userId, refreshId: `rt-${userId}`, scopes: "offers" })
  await db.insert(verification).values({
    id: `v-${userId}`,
    identifier: `reset-password:${userId}`,
    value: userId,
    expiresAt: at,
    createdAt: at,
    updatedAt: at,
  })
}

/** Row counts of every table that holds user data, for one user. */
async function counts(userId: string) {
  const own = (await db.select({ id: offers.id }).from(offers).where(eq(offers.user_id, userId))).map((o) => o.id)
  const events = (await db.select().from(offerEvents)).filter((e) => own.includes(e.offer_id))
  const docs = await db.select().from(documents).where(eq(documents.user_id, userId))
  return {
    user: (await db.select().from(user).where(eq(user.id, userId))).length,
    session: (await db.select().from(session).where(eq(session.userId, userId))).length,
    account: (await db.select().from(account).where(eq(account.userId, userId))).length,
    verification: (await db.select().from(verification).where(eq(verification.value, userId))).length,
    offers: own.length,
    events: events.length,
    documents: docs.length,
    objects: [...bucket.objects.keys()].filter((k) => k.startsWith(`${userId}/`)).length,
    oauthClient: (await db.select().from(oauthClient).where(eq(oauthClient.userId, userId))).length,
    oauthConsent: (await db.select().from(oauthConsent).where(eq(oauthConsent.userId, userId))).length,
    refresh: (await db.select().from(oauthRefreshToken).where(eq(oauthRefreshToken.userId, userId))).length,
    access: (await db.select().from(oauthAccessToken).where(eq(oauthAccessToken.userId, userId))).length,
  }
}

const EMPTY = {
  user: 0,
  session: 0,
  account: 0,
  verification: 0,
  offers: 0,
  events: 0,
  documents: 0,
  objects: 0,
  oauthClient: 0,
  oauthConsent: 0,
  refresh: 0,
  access: 0,
}

let n = 0
let a: { cookie: string; userId: string }
let b: { cookie: string; userId: string }
beforeEach(async () => {
  n++
  a = await signUp(`a${n}@example.com`)
  b = await signUp(`b${n}@example.com`)
  await fill(a.userId, `a${n}`)
  await fill(b.userId, `b${n}`)
})

describe("deleteAccountData", () => {
  it("erases every row and object of the user and leaves the other user untouched", async () => {
    const before = await counts(b.userId)
    assert.ok(Object.values(await counts(a.userId)).every((c) => c > 0), "user A has data everywhere")

    await deleteAccountData(ctxOf(a.userId))

    assert.deepEqual(await counts(a.userId), EMPTY)
    assert.deepEqual(await counts(b.userId), before)
  })

  it("is harmless when run twice", async () => {
    await deleteAccountData(ctxOf(a.userId))
    await deleteAccountData(ctxOf(a.userId))
    assert.deepEqual(await counts(a.userId), EMPTY)
    assert.equal((await counts(b.userId)).offers, 2)
  })

  it("changes nothing in D1 when an R2 delete fails, and a retry finishes", async () => {
    const original = bucket.delete.bind(bucket)
    bucket.delete = async () => {
      throw new Error("R2 down")
    }
    try {
      await assert.rejects(deleteAccountData(ctxOf(a.userId)), (e) => e instanceof OfferError && e.code === "storage_unavailable")
    } finally {
      bucket.delete = original
    }
    const still = await counts(a.userId)
    assert.equal(still.user, 1)
    assert.equal(still.documents, 1)
    assert.equal(still.objects, 1)

    await deleteAccountData(ctxOf(a.userId))
    assert.deepEqual(await counts(a.userId), EMPTY)
  })

  it("refuses without storage when the user has documents", async () => {
    await assert.rejects(
      deleteAccountData({ ...ctxOf(a.userId), docs: undefined }),
      (e) => e instanceof OfferError && e.code === "storage_unavailable"
    )
    assert.equal((await counts(a.userId)).user, 1)
  })
})

describe("POST /api/auth/delete-user", () => {
  it("needs the right password, then erases the account and clears the cookie", async () => {
    const wrong = await call("/api/auth/delete-user", { password: "wrong password!" }, a.cookie)
    assert.equal(wrong.status, 400)
    assert.equal((await counts(a.userId)).offers, 2)

    const before = await counts(b.userId)
    const res = await call("/api/auth/delete-user", { password: PASSWORD }, a.cookie)
    assert.equal(res.status, 200, await res.clone().text())
    assert.ok(
      res.headers.getSetCookie().some((c) => c.startsWith("better-auth.session_token=;") || /Max-Age=0/i.test(c)),
      "session cookie cleared"
    )
    assert.deepEqual(await counts(a.userId), EMPTY)
    assert.deepEqual(await counts(b.userId), before)

    // The old cookie no longer works.
    const again = await call("/api/auth/delete-user", { password: PASSWORD }, a.cookie)
    assert.equal(again.status, 401)
  })

  it("without a password, needs a fresh session", async () => {
    await db
      .update(session)
      .set({ createdAt: new Date(Date.now() - 10 * 60 * 1000) })
      .where(eq(session.userId, a.userId))
    const stale = await call("/api/auth/delete-user", {}, a.cookie)
    assert.equal(stale.status, 400)
    assert.equal(((await stale.json()) as { code: string }).code, "SESSION_EXPIRED")
    assert.equal((await counts(a.userId)).user, 1)

    // A session created just now (a new sign-in) may delete without a password.
    const fresh = await call("/api/auth/delete-user", {}, b.cookie)
    assert.equal(fresh.status, 200, await fresh.clone().text())
    assert.deepEqual(await counts(b.userId), EMPTY)
    assert.equal((await counts(a.userId)).offers, 2)
  })
})

describe("sign-up gate", () => {
  it("refuses new accounts when sign-up is off", async () => {
    const closed = createAuth({ db, secret: "test-secret-".padEnd(40, "x"), baseURL: BASE, allowSignUp: false, rateLimit: false })
    const res = await closed.handler(
      new Request(BASE + "/api/auth/sign-up/email", {
        method: "POST",
        headers: { origin: BASE, "content-type": "application/json" },
        body: JSON.stringify({ email: "stranger@example.com", password: PASSWORD, name: "Stranger" }),
      })
    )
    assert.notEqual(res.status, 200)
    assert.equal((await db.select().from(user).where(eq(user.email, "stranger@example.com"))).length, 0)
  })
})
