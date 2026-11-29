import { getCloudflareContext } from "@opennextjs/cloudflare"
import { headers } from "next/headers"
import { redirect } from "next/navigation"

import { SignInForm } from "@/components/sign-in-form"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { githubConfigured, makeAuth } from "@/lib/auth.ts"
import { getI18n } from "@/lib/i18n/server.ts"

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
  const oauthFlow = typeof (await searchParams).sig === "string"
  if (session && !oauthFlow) redirect("/")

  return (
    <main className="mx-auto flex min-h-screen max-w-sm items-center px-4">
      <Card className="w-full">
        <CardHeader>
          <CardTitle>Suzaire</CardTitle>
          <CardDescription>{t("auth.tagline")}</CardDescription>
        </CardHeader>
        <CardContent>
          <SignInForm
            signUpAllowed={env.ALLOW_SIGNUP === "true"}
            github={githubConfigured(env)}
          />
        </CardContent>
      </Card>
    </main>
  )
}
