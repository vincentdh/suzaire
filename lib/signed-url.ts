// Shared by Next.js and the MCP server: relative imports with .ts, erasable TS only.
// Short-lived signed URLs for document transfers that an MCP client cannot do
// inside a tool call. They point at our own Worker and are checked without a
// session: the token carries the user, the offer, the action and the expiry,
// signed with HMAC-SHA256. The key is derived from BETTER_AUTH_SECRET with its
// own label, so a signature is never valid for anything else the secret signs.

import { OfferError } from "./errors.ts"

export const SIGNED_URL_TTL_SECONDS = 10 * 60
const KEY_LABEL = "suzaire/signed-document-url/v1"

export type SignedAction = "download" | "upload"

export type SignedClaims = {
  /** User id. */
  u: string
  /** Offer id. */
  o: number
  action: SignedAction
  /** Expiry, seconds since the epoch. */
  e: number
  /** Upload only: the sanitized file name the client announced. */
  f?: string
}

const encoder = new TextEncoder()

function b64url(bytes: Uint8Array): string {
  let s = ""
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function fromB64url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) return null
  try {
    const s = atob(value.replace(/-/g, "+").replace(/_/g, "/"))
    return Uint8Array.from(s, (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}

async function signingKey(secret: string): Promise<CryptoKey> {
  const root = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  const derived = await crypto.subtle.sign("HMAC", root, encoder.encode(KEY_LABEL))
  return crypto.subtle.importKey("raw", derived, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"])
}

export async function signToken(
  secret: string,
  claims: Omit<SignedClaims, "e">,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<{ token: string; expiresAt: number }> {
  const full: SignedClaims = { ...claims, e: nowSeconds + SIGNED_URL_TTL_SECONDS }
  const body = b64url(encoder.encode(JSON.stringify(full)))
  const signature = await crypto.subtle.sign("HMAC", await signingKey(secret), encoder.encode(body))
  return { token: `${body}.${b64url(new Uint8Array(signature))}`, expiresAt: full.e }
}

/**
 * The token's claims when the signature is genuine (checked by `subtle.verify`,
 * constant time), the action and offer are the expected ones and it has not
 * expired; otherwise `signed_url_invalid` or `signed_url_expired`.
 */
export async function verifyToken(
  secret: string,
  token: string | null,
  expected: { action: SignedAction; offerId: number },
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<SignedClaims> {
  const invalid = () => new OfferError("signed_url_invalid")
  const [body, sig, extra] = (token ?? "").split(".")
  if (!body || !sig || extra !== undefined) throw invalid()
  const signature = fromB64url(sig)
  if (!signature) throw invalid()
  const ok = await crypto.subtle.verify("HMAC", await signingKey(secret), signature as BufferSource, encoder.encode(body))
  if (!ok) throw invalid()
  let claims: SignedClaims
  try {
    claims = JSON.parse(new TextDecoder().decode(fromB64url(body) ?? new Uint8Array()))
  } catch {
    throw invalid()
  }
  if (
    typeof claims.u !== "string" ||
    !claims.u ||
    claims.o !== expected.offerId ||
    claims.action !== expected.action ||
    typeof claims.e !== "number"
  ) {
    throw invalid()
  }
  if (claims.e <= nowSeconds) throw new OfferError("signed_url_expired")
  return claims
}

/** `<BETTER_AUTH_URL origin>/api/offers/<id>/cover-letter/signed?token=…` — never built from a Host header. */
export function signedUrl(baseURL: string, offerId: number, token: string): string {
  const origin = new URL(baseURL).origin
  return `${origin}/api/offers/${offerId}/cover-letter/signed?token=${encodeURIComponent(token)}`
}
