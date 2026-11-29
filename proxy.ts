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
  // Not protected here: auth routes, the sign-in page, assets, and the MCP
  // routes (they get their own OAuth in wave 2).
  matcher: ["/((?!api/auth|api/mcp|mcp|sign-in|_next/static|_next/image|favicon.ico).*)"],
}
