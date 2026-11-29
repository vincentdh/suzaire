import { getCloudflareContext } from "@opennextjs/cloudflare"
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider"
import { headers } from "next/headers"
import { redirect } from "next/navigation"

import { ConsentForm } from "@/components/consent-form"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { OAUTH_SCOPES } from "@/lib/auth-config.ts"
import { makeAuth } from "@/lib/auth.ts"
import { getI18n } from "@/lib/i18n/server.ts"

// Consent page of the OAuth authorization server (MCP clients). Better Auth's
// /oauth2/authorize sends the user here with a signed copy of the request; the
// form posts the decision back to /api/auth/oauth2/consent with that copy.

export async function generateMetadata() {
  const { t } = await getI18n()
  return { title: `${t("consent.title")} · Suzaire` }
}

const KNOWN_SCOPES = new Set(OAUTH_SCOPES)

export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { t } = await getI18n()
  const { env } = await getCloudflareContext({ async: true })
  const auth = makeAuth(env)
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(key, v)
  }
  const query = params.toString()

  const requestHeaders = await headers()
  const session = await auth.api.getSession({ headers: requestHeaders })
  // The signed request is valid on the sign-in page too: sign in, then come back.
  if (!session) redirect(query ? `/sign-in?${query}` : "/sign-in")

  const valid = query !== "" && (await verifyOAuthQueryParams(query, (await auth.$context).secret))
  const clientId = params.get("client_id")
  const client =
    valid && clientId
      ? await auth.api
          .getOAuthClientPublic({ query: { client_id: clientId }, headers: requestHeaders })
          .catch(() => null)
      : null
  let redirectHost: string | null = null
  try {
    redirectHost = new URL(params.get("redirect_uri") ?? "").host || null
  } catch {
    redirectHost = null
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md items-center px-4">
      <Card className="w-full">
        <CardHeader>
          <CardTitle>{t("consent.title")}</CardTitle>
          {valid && client && (
            <CardDescription>
              {t("consent.intro", { client: client.client_name || t("consent.unnamedClient") })}
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm">
          {!valid || !client || !redirectHost ? (
            <p role="alert" className="text-destructive">
              {t("consent.invalid")}
            </p>
          ) : (
            <>
              <p>{t("consent.access")}</p>
              <ul className="list-disc pl-5">
                {(params.get("scope") ?? "")
                  .split(" ")
                  .filter(Boolean)
                  .map((scope) => (
                    <li key={scope}>{KNOWN_SCOPES.has(scope) ? t(`consent.scopes.${scope}`) : scope}</li>
                  ))}
              </ul>
              <p>{t("consent.redirect", { host: redirectHost })}</p>
              <p className="text-muted-foreground">{t("consent.warning")}</p>
              <p className="text-muted-foreground">{t("consent.signedInAs", { email: session.user.email })}</p>
              <ConsentForm />
            </>
          )}
        </CardContent>
      </Card>
    </main>
  )
}
