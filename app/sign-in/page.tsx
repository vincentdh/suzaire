import { getCloudflareContext } from "@opennextjs/cloudflare"
import { headers } from "next/headers"
import Link from "next/link"
import { redirect } from "next/navigation"

import { SignInForm } from "@/components/sign-in-form"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { githubConfigured, makeAuth } from "@/lib/auth.ts"
import { getI18n } from "@/lib/i18n/server.ts"

const KNOWN_OAUTH_ERRORS = ["signup_disabled", "account_not_linked"]

export async function generateMetadata() {
  const { t } = await getI18n()
  return { title: `${t("auth.title")} · Suzaire` }
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { t } = await getI18n()
  const { env } = await getCloudflareContext({ async: true })
  const session = await makeAuth(env).api.getSession({ headers: await headers() })
  // `sig`: an OAuth authorization request (MCP client) sent the user here; the
  // form sends it back with the sign-in so the flow resumes (even when a
  // session exists: `prompt=login` asks for a fresh sign-in).
  const params = await searchParams
  const oauthFlow = typeof params.sig === "string"
  // After an account deletion (components/delete-account.tsx): neutral message.
  const deleted = params.deleted === "1"
  if (session && !oauthFlow) redirect("/")
  // Better Auth sends the user back with ?error=<code> when a social sign-in fails
  // (for example sign-up closed): show a message, never the raw code.
  const errorCode = typeof params.error === "string" ? params.error : null
  const errorMessage = errorCode
    ? t(KNOWN_OAUTH_ERRORS.includes(errorCode) ? `auth.errors.${errorCode}` : "auth.errors.generic")
    : null

  return (
    <main className="mx-auto flex min-h-screen max-w-sm items-center px-4">
      <Card className="w-full">
        <CardHeader>
          <CardTitle>Suzaire</CardTitle>
          <CardDescription>{t("auth.tagline")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {errorMessage && (
            <p role="alert" className="border border-destructive px-3 py-2 text-sm text-destructive">
              {errorMessage}
            </p>
          )}
          {deleted && (
            <p role="status" className="border px-3 py-2 text-sm">
              {t("account.deleted")}
            </p>
          )}
          <SignInForm
            signUpAllowed={env.ALLOW_SIGNUP === "true"}
            github={githubConfigured(env)}
          />
          <Link href="/privacy" className="text-center text-xs text-muted-foreground underline underline-offset-4">
            {t("privacyLink")}
          </Link>
        </CardContent>
      </Card>
    </main>
  )
}
