import { NextResponse, type NextRequest } from "next/server"
import { getSessionCookie } from "better-auth/cookies"

// Optimistic check only: a request without a session cookie goes to the sign-in
// page. The cookie is not validated here; `getCtx()` checks the session against
// the database on every page and Server Action.
export function proxy(request: NextRequest) {
  if (!getSessionCookie(request)) {
    return NextResponse.redirect(new URL("/sign-in", request.url))
  }
  return NextResponse.next()
}

export const config = {
  // Not protected here: auth routes, the sign-in, consent and privacy pages (the consent
  // page sends a signed-out user to /sign-in with the OAuth request), assets,
  // the cover letter endpoints (session check or signed URL in the handler, JSON 401 instead of a redirect, no body buffering),
  // the MCP endpoint (bearer tokens) and the OAuth discovery documents.
  matcher: ["/((?!api/auth|api/offers|mcp|\\.well-known|sign-in|consent|privacy|_next/static|_next/image|favicon.ico).*)"],
}
