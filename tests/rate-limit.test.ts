import assert from "node:assert/strict"
import { after, describe, it } from "node:test"

import { sql } from "drizzle-orm"

import { createAuth } from "../lib/auth-config.ts"
import { nodeDb } from "../lib/node-db.ts"
import { createTestDb } from "./helpers.ts"

// Rate limiting with the database store: two auth instances over the same
// database stand for two Workers, and must share their counters. The client IP
// is `cf-connecting-ip` (set by Cloudflare's edge; X-Forwarded-For is ignored).

const testDb = createTestDb()
after(() => testDb.cleanup())

const BASE = "http://localhost:3000"
const db = nodeDb()
const settings = { db, secret: "test-secret-".padEnd(40, "x"), baseURL: BASE, allowSignUp: true }
const workers = [createAuth(settings), createAuth(settings)]

function register(i: number, ip: string, extra: Record<string, string> = {}) {
  return workers[i % 2].handler(
    new Request(`${BASE}/api/auth/oauth2/register`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": ip, ...extra },
      body: JSON.stringify({
        client_name: `Client ${i}`,
        redirect_uris: ["http://127.0.0.1:8976/callback"],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      }),
    })
  )
}

function token(i: number, ip: string) {
  return workers[i % 2].handler(
    new Request(`${BASE}/api/auth/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "cf-connecting-ip": ip },
      body: new URLSearchParams({ grant_type: "authorization_code", code: "nope", client_id: "nope" }).toString(),
    })
  )
}

describe("rate limiting (database store)", () => {
  it("limits client registration to 10 per hour per IP, across instances", async () => {
    for (let i = 0; i < 10; i++) {
      const res = await register(i, "203.0.113.7", { "x-forwarded-for": `198.51.100.${i}` })
      assert.equal(res.status, 201, await res.clone().text())
    }
    const refused = await register(10, "203.0.113.7", { "x-forwarded-for": "198.51.100.99" })
    assert.equal(refused.status, 429)
    assert.ok(Number(refused.headers.get("x-retry-after")) > 0)
    // Another client is not affected.
    assert.equal((await register(11, "203.0.113.8")).status, 201)
  })

  it("limits the token endpoint (20 per minute per IP)", async () => {
    for (let i = 0; i < 20; i++) assert.notEqual((await token(i, "203.0.113.9")).status, 429, `request ${i}`)
    assert.equal((await token(20, "203.0.113.9")).status, 429)
  })

  it("keeps the counters in the rate_limit table", async () => {
    const rows = await db.all<[string, number]>(sql`select key, count from rate_limit order by key`)
    const keys = rows.map((r) => String(Object.values(r)[0]))
    assert.ok(keys.some((k) => k.includes("203.0.113.7") && k.includes("/oauth2/register")), keys.join(", "))
    assert.ok(keys.some((k) => k.includes("203.0.113.9") && k.includes("/oauth2/token")), keys.join(", "))
  })
})
