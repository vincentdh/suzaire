import { eq, inArray, or } from "drizzle-orm"

// Shared by Next.js and tests: relative imports with .ts, erasable TS only.
// Account deletion (Québec Law 25: erasure). Every statement is filtered on
// `ctx.userId`; nothing here can touch another user's rows.
//
// Order (R2 and D1 cannot share a transaction):
// 1. delete the R2 objects of the user's documents (idempotent). If any delete
//    fails, throw BEFORE touching D1: every row still points at its object (or
//    at one already gone), nothing is orphaned and a retry finishes the job.
// 2. delete every D1 row in one `batch()` (atomic: all or nothing).
// Idempotent: a second call finds nothing and succeeds.
// Not user data, so kept: `rate_limit` (keyed by IP and path) and `jwks`.

import { account, session, user, verification } from "./auth-schema.ts"
import type { Ctx } from "./context.ts"
import { OfferError } from "./errors.ts"
import {
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
} from "./oauth-schema.ts"
import { documents, offerEvents, offers } from "./schema.ts"

/** Permanently erases everything stored for `ctx.userId`, the user row included. */
export async function deleteAccountData(ctx: Ctx): Promise<void> {
  const { db, userId } = ctx

  const files = await db.select({ key: documents.r2_key }).from(documents).where(eq(documents.user_id, userId))
  if (files.length) {
    if (!ctx.docs) throw new OfferError("storage_unavailable")
    const docs = ctx.docs
    const results = await Promise.allSettled(files.map((f) => docs.delete(f.key)))
    if (results.some((r) => r.status === "rejected")) throw new OfferError("storage_unavailable")
  }

  const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId))
  const ownOffers = db.select({ id: offers.id }).from(offers).where(eq(offers.user_id, userId))

  await db.batch([
    // OAuth: tokens, consents, then clients registered by this user.
    db.delete(oauthAccessToken).where(eq(oauthAccessToken.userId, userId)),
    db.delete(oauthRefreshToken).where(eq(oauthRefreshToken.userId, userId)),
    db.delete(oauthConsent).where(eq(oauthConsent.userId, userId)),
    db.delete(oauthClient).where(eq(oauthClient.userId, userId)),
    // Application data.
    db.delete(documents).where(eq(documents.user_id, userId)),
    db.delete(offerEvents).where(inArray(offerEvents.offer_id, ownOffers)),
    db.delete(offers).where(eq(offers.user_id, userId)),
    // Better Auth: sign-in state, linked accounts (password hash, GitHub tokens),
    // one-time tokens (value = user id; sign-up and email links use the email as identifier).
    db.delete(session).where(eq(session.userId, userId)),
    db.delete(account).where(eq(account.userId, userId)),
    db
      .delete(verification)
      .where(row ? or(eq(verification.value, userId), eq(verification.identifier, row.email)) : eq(verification.value, userId)),
    db.delete(user).where(eq(user.id, userId)),
  ])
}
