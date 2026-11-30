import assert from "node:assert/strict"
import { createHash, randomBytes } from "node:crypto"
import { after, describe, it, mock } from "node:test"

import { eq } from "drizzle-orm"

import { createAuth } from "../lib/auth-config.ts"
import { user } from "../lib/auth-schema.ts"
import type { Ctx } from "../lib/context.ts"
import { nodeDb } from "../lib/node-db.ts"
import { createOffer, listEvents, listOffers as listOffersOf } from "../lib/offers.ts"
import { handleMcpRequest } from "../mcp/handler.ts"
import { createTestDb, newSignupCode } from "./helpers.ts"

// End to end over node:sqlite with the real migrations: dynamic client
// registration, authorization code + PKCE through the sign-in and consent
// steps, then /mcp with and without tokens, and isolation between two users.

const testDb = createTestDb()
after(() => testDb.cleanup())

const BASE = "http://localhost:3000"
const RESOURCE = `${BASE}/mcp`
const REDIRECT = "http://127.0.0.1:8976/callback"
const db = nodeDb()
// Rate limiting is tested in rate-limit.test.ts: here every request would share one bucket.
const auth = createAuth({
  db,
  secret: "test-secret-".padEnd(40, "x"),
  baseURL: BASE,
  rateLimit: false,
})

function url(path: string): string {
  return BASE + path
}

/** A same-origin browser request to the auth handler. */
async function call(
  path: string,
  init: { method?: string; cookie?: string; json?: unknown; form?: Record<string, string> } = {}
): Promise<Response> {
  const headers = new Headers({ origin: BASE })
  if (init.cookie) headers.set("cookie", init.cookie)
  let body: string | undefined
  if (init.json !== undefined) {
    headers.set("content-type", "application/json")
    body = JSON.stringify(init.json)
  } else if (init.form) {
    headers.set("content-type", "application/x-www-form-urlencoded")
    body = new URLSearchParams(init.form).toString()
  }
  return auth.handler(new Request(url(path), { method: init.method ?? (body ? "POST" : "GET"), headers, body }))
}

function sessionCookie(response: Response): string {
  const cookies = response.headers.getSetCookie().map((c) => c.split(";")[0])
  const session = cookies.find((c) => c.startsWith("better-auth.session_token="))
  assert.ok(session, "session cookie")
  return session
}

async function signUp(email: string, timeZone?: string): Promise<{ cookie: string; userId: string }> {
  const res = await call("/api/auth/sign-up/email", {
    json: { email, password: "correct horse battery", name: email, timeZone },
    cookie: newSignupCode().cookie,
  })
  assert.equal(res.status, 200, await res.clone().text())
  const body = (await res.json()) as { user: { id: string } }
  return { cookie: sessionCookie(res), userId: body.user.id }
}

async function registerClient(): Promise<string> {
  const res = await auth.handler(
    new Request(url("/api/auth/oauth2/register"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_name: "Test MCP client",
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      }),
    })
  )
  assert.equal(res.status, 201, await res.clone().text())
  const body = (await res.json()) as { client_id: string; client_secret?: string }
  assert.equal(body.client_secret, undefined, "public client")
  return body.client_id
}

function pkce() {
  const verifier = randomBytes(32).toString("base64url")
  const challenge = createHash("sha256").update(verifier).digest("base64url")
  return { verifier, challenge }
}

function authorizePath(clientId: string, challenge: string, extra: Record<string, string> = {}): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT,
    scope: "openid offline_access offers",
    state: "xyz",
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: RESOURCE,
    ...extra,
  })
  return `/api/auth/oauth2/authorize?${params}`
}

/** Follows the flow to a code: authorize (signed in) -> consent page -> accept. */
async function getCode(
  clientId: string,
  cookie: string,
  challenge: string,
  extra: Record<string, string> = {}
): Promise<string> {
  const res = await call(authorizePath(clientId, challenge, extra), { cookie })
  assert.equal(res.status, 302)
  let location = new URL(res.headers.get("location")!, BASE)
  if (location.pathname === "/consent") {
    const consent = await call("/api/auth/oauth2/consent", {
      cookie,
      json: { accept: true, oauth_query: location.search.slice(1) },
    })
    assert.equal(consent.status, 200, await consent.clone().text())
    location = new URL(((await consent.json()) as { url: string }).url)
  }
  assert.equal(location.origin + location.pathname, REDIRECT)
  assert.equal(location.searchParams.get("state"), "xyz")
  return location.searchParams.get("code")!
}

async function exchange(clientId: string, code: string, verifier: string) {
  const res = await call("/api/auth/oauth2/token", {
    form: {
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
      resource: RESOURCE,
    },
  })
  return { status: res.status, body: (await res.json()) as Record<string, string> }
}

async function mcp(token: string | undefined, body: unknown, extraHeaders: Record<string, string> = {}) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    ...extraHeaders,
  }
  if (token) headers.authorization = `Bearer ${token}`
  return handleMcpRequest(new Request(RESOURCE, { method: "POST", headers, body: JSON.stringify(body) }), {
    auth,
    db,
    baseURL: BASE,
  })
}

async function timeZoneOf(userId: string): Promise<string> {
  const [row] = await db.select({ timeZone: user.timeZone }).from(user).where(eq(user.id, userId))
  return row.timeZone
}

const listOffers = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_offers", arguments: {} } }

async function employers(token: string): Promise<string[]> {
  const res = await mcp(token, listOffers)
  assert.equal(res.status, 200, await res.clone().text())
  const body = (await res.json()) as { result: { content: { text: string }[] } }
  return body.result.content.map((c) => c.text).join("\n").match(/Alpha|Bravo/g) ?? []
}

describe("MCP OAuth", async () => {
  const alice = await signUp("alice@example.com", "Asia/Tokyo")
  const bob = await signUp("bob@example.com")
  const ctx = (userId: string): Ctx => ({ db, userId, actor: "human", timeZone: "America/Toronto" })
  await createOffer(ctx(alice.userId), { employer: "Alpha Inc", status: "new" })
  await createOffer(ctx(bob.userId), { employer: "Bravo Ltd", status: "new" })
  const clientId = await registerClient()

  let aliceToken = ""
  let aliceIdToken = ""

  it("publishes protected resource and authorization server metadata", async () => {
    const prm = await auth.handler(new Request(url("/.well-known/oauth-protected-resource/mcp")))
    assert.equal(prm.status, 200)
    const doc = (await prm.json()) as { resource: string; authorization_servers: string[]; scopes_supported: string[] }
    assert.equal(doc.resource, RESOURCE)
    assert.deepEqual(doc.authorization_servers, [`${BASE}/api/auth`])
    assert.deepEqual(doc.scopes_supported, ["offers"])

    const as = (await auth.api.getOAuthServerConfig()) as unknown as Record<string, unknown>
    assert.equal(as.issuer, `${BASE}/api/auth`)
    assert.ok((as.code_challenge_methods_supported as string[]).includes("S256"))
    assert.equal(as.registration_endpoint, `${BASE}/api/auth/oauth2/register`)
    assert.ok(!(as.grant_types_supported as string[]).includes("client_credentials"))
    assert.ok((as.scopes_supported as string[]).includes("offers"))
  })

  it("sends a signed-out user to /sign-in and resumes the flow after sign-in", async () => {
    const { challenge } = pkce()
    const res = await call(authorizePath(clientId, challenge))
    assert.equal(res.status, 302)
    const location = new URL(res.headers.get("location")!, BASE)
    assert.equal(location.pathname, "/sign-in")
    assert.ok(location.searchParams.get("sig"))

    const signIn = await call("/api/auth/sign-in/email", {
      json: { email: "alice@example.com", password: "correct horse battery", oauth_query: location.search.slice(1) },
    })
    assert.equal(signIn.status, 200)
    const next = (await signIn.json()) as { redirect: boolean; url: string }
    assert.equal(next.redirect, true)
    assert.equal(new URL(next.url, BASE).pathname, "/consent")
  })

  it("rejects a tampered signed request", async () => {
    const { challenge } = pkce()
    const res = await call(authorizePath(clientId, challenge), { cookie: alice.cookie })
    const query = new URL(res.headers.get("location")!, BASE).searchParams
    query.set("redirect_uri", "https://evil.example/cb")
    const consent = await call("/api/auth/oauth2/consent", {
      cookie: alice.cookie,
      json: { accept: true, oauth_query: query.toString() },
    })
    assert.equal(consent.status, 400)
  })

  it("rejects an unregistered redirect URI before any redirect", async () => {
    const { challenge } = pkce()
    const res = await call(authorizePath(clientId, challenge, { redirect_uri: "https://evil.example/cb" }), {
      cookie: alice.cookie,
    })
    const location = new URL(res.headers.get("location") ?? "", BASE)
    assert.equal(location.origin, BASE)
    assert.equal(location.searchParams.get("error"), "invalid_redirect")
  })

  it("requires PKCE and the right verifier", async () => {
    const noPkce = await call(
      `/api/auth/oauth2/authorize?${new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: REDIRECT,
        scope: "openid",
        state: "xyz",
        resource: RESOURCE,
      })}`,
      { cookie: alice.cookie }
    )
    const refused = new URL(noPkce.headers.get("location")!, BASE).searchParams
    assert.equal(refused.get("code"), null)
    assert.equal(refused.get("error"), "invalid_request")

    const { challenge } = pkce()
    const code = await getCode(clientId, alice.cookie, challenge)
    const wrong = await exchange(clientId, code, pkce().verifier)
    assert.equal(wrong.status, 400)
    assert.equal(wrong.body.error, "invalid_grant")
  })

  it("issues an audience-bound access token for the MCP resource", async () => {
    const { challenge, verifier } = pkce()
    const code = await getCode(clientId, alice.cookie, challenge)
    const { status, body } = await exchange(clientId, code, verifier)
    assert.equal(status, 200, JSON.stringify(body))
    assert.equal(body.token_type, "Bearer")
    assert.ok(body.refresh_token)
    aliceToken = body.access_token
    aliceIdToken = body.id_token
    const payload = JSON.parse(Buffer.from(aliceToken.split(".")[1], "base64url").toString())
    assert.equal(payload.sub, alice.userId)
    assert.ok([payload.aud].flat().includes(RESOURCE))

    // The code is single use.
    const again = await exchange(clientId, code, verifier)
    assert.equal(again.status, 400)
  })

  it("refuses a token without the offers scope (403 insufficient_scope)", async () => {
    const { challenge, verifier } = pkce()
    const code = await getCode(clientId, alice.cookie, challenge, { scope: "openid offline_access" })
    const { status, body } = await exchange(clientId, code, verifier)
    assert.equal(status, 200, JSON.stringify(body))
    assert.ok(!body.scope.split(" ").includes("offers"))
    const res = await mcp(body.access_token, listOffers)
    assert.equal(res.status, 403)
    const header = res.headers.get("www-authenticate") ?? ""
    assert.match(header, /^Bearer /)
    assert.match(header, /error="insufficient_scope"/)
    assert.match(header, /scope="offers"/)
  })

  it("grants the offers scope by default when the client asks for no scope", async () => {
    const { challenge, verifier } = pkce()
    const params = new URLSearchParams(authorizePath(clientId, challenge).split("?")[1])
    params.delete("scope")
    const res = await call(`/api/auth/oauth2/authorize?${params}`, { cookie: alice.cookie })
    assert.equal(res.status, 302)
    let location = new URL(res.headers.get("location")!, BASE)
    if (location.pathname === "/consent") {
      assert.ok(location.searchParams.get("scope")?.split(" ").includes("offers"), location.search)
      const consent = await call("/api/auth/oauth2/consent", {
        cookie: alice.cookie,
        json: { accept: true, oauth_query: location.search.slice(1) },
      })
      location = new URL(((await consent.json()) as { url: string }).url)
    }
    const { status, body } = await exchange(clientId, location.searchParams.get("code")!, verifier)
    assert.equal(status, 200, JSON.stringify(body))
    assert.ok(body.scope.split(" ").includes("offers"), body.scope)
    assert.equal((await mcp(body.access_token, listOffers)).status, 200)
  })

  it("answers 401 with WWW-Authenticate without a token", async () => {
    const res = await mcp(undefined, listOffers)
    assert.equal(res.status, 401)
    const header = res.headers.get("www-authenticate") ?? ""
    assert.match(header, /^Bearer /)
    assert.ok(header.includes(`resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp"`), header)
    assert.match(header, /scope="offers"/)
  })

  it("rejects tampered, foreign and expired tokens", async () => {
    const [h, p, s] = aliceToken.split(".")
    const forged = JSON.parse(Buffer.from(p, "base64url").toString())
    forged.sub = bob.userId
    const tampered = [h, Buffer.from(JSON.stringify(forged)).toString("base64url"), s].join(".")
    assert.equal((await mcp(tampered, listOffers)).status, 401)
    assert.equal((await mcp(aliceToken.slice(0, -2) + "AA", listOffers)).status, 401)
    assert.equal((await mcp("not-a-jwt", listOffers)).status, 401)
    // An ID token is signed with the same keys but is not for this resource.
    assert.ok(aliceIdToken)
    assert.equal((await mcp(aliceIdToken, listOffers)).status, 401)

    mock.timers.enable({ apis: ["Date"], now: Date.now() + 2 * 3600 * 1000 })
    try {
      assert.equal((await mcp(aliceToken, listOffers)).status, 401)
    } finally {
      mock.timers.reset()
    }
  })

  it("rejects a token without the MCP resource (opaque, no audience)", async () => {
    const { challenge, verifier } = pkce()
    const res = await call(authorizePath(clientId, challenge, { resource: "" }).replace(/&resource=$/, ""), {
      cookie: alice.cookie,
    })
    const location = new URL(res.headers.get("location")!, BASE)
    const code = location.searchParams.get("code")
    assert.ok(code)
    const token = await call("/api/auth/oauth2/token", {
      form: { grant_type: "authorization_code", code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier },
    })
    const body = (await token.json()) as { access_token?: string }
    assert.ok(body.access_token)
    assert.equal(body.access_token.split(".").length, 1, "opaque token")
    assert.equal((await mcp(body.access_token, listOffers)).status, 401)
  })

  it("rejects a browser request from another origin", async () => {
    const res = await mcp(aliceToken, listOffers, { origin: "https://evil.example" })
    assert.equal(res.status, 403)
  })

  it("gives each user only their own offers", async () => {
    assert.deepEqual(await employers(aliceToken), ["Alpha"])

    const { challenge, verifier } = pkce()
    const code = await getCode(clientId, bob.cookie, challenge)
    const { body } = await exchange(clientId, code, verifier)
    assert.deepEqual(await employers(body.access_token), ["Bravo"])
  })

  it("logs MCP writes with actor ai for the token's user", async () => {
    const res = await mcp(aliceToken, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "add_offer", arguments: { employer: "Alpha Two" } },
    })
    assert.equal(res.status, 200)
    const mine = await listOffersOf(ctx(alice.userId))
    const added = mine.find((o) => o.employer === "Alpha Two")
    assert.ok(added)
    const events = await listEvents(ctx(alice.userId), added.id)
    assert.ok(events.every((e) => e.actor === "ai"))
    assert.equal((await listOffersOf(ctx(bob.userId))).some((o) => o.employer === "Alpha Two"), false)
  })

  it("stores the time zone sent at sign-up, validated", async () => {
    assert.equal(await timeZoneOf(alice.userId), "Asia/Tokyo")
    assert.equal(await timeZoneOf(bob.userId), "America/Toronto", "default without one")
    for (const [i, bad] of ["Mars/Olympus", "+05:00", "not a zone"].entries()) {
      const { userId } = await signUp(`tz${i}@example.com`, bad)
      assert.equal(await timeZoneOf(userId), "America/Toronto", bad)
    }
    const update = await call("/api/auth/update-user", { cookie: bob.cookie, json: { timeZone: "Nowhere/Land" } })
    assert.equal(update.status, 400)
    assert.equal(await timeZoneOf(bob.userId), "America/Toronto")
  })

  it("dates MCP writes in the token user's time zone", async () => {
    // Just after midnight in Tokyo, still the day before in Toronto.
    mock.timers.enable({ apis: ["Date"], now: new Date("2026-03-10T15:30:00Z").getTime() })
    let res: Response
    try {
      res = await mcp(aliceToken, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "add_offer", arguments: { employer: "Alpha Tokyo" } },
      })
    } finally {
      mock.timers.reset()
    }
    assert.equal(res.status, 200)
    const added = (await listOffersOf(ctx(alice.userId))).find((o) => o.employer === "Alpha Tokyo")
    assert.equal(added?.seen_at, "2026-03-11")
  })
})
