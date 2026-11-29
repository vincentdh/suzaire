import { getCloudflareContext } from "@opennextjs/cloudflare"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/d1"
import { headers } from "next/headers"
import Link from "next/link"
import { redirect } from "next/navigation"

import { AppHeader } from "@/components/app-header"
import { DeleteAccount } from "@/components/delete-account"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { SESSION_FRESH_AGE } from "@/lib/auth-config.ts"
import { account } from "@/lib/auth-schema.ts"
import { githubConfigured, makeAuth } from "@/lib/auth.ts"
import { getI18n } from "@/lib/i18n/server.ts"


/** Whether a session created at `createdAt` may still delete the account without a password. */
function isFresh(createdAt: Date | string): boolean {
  return Date.now() - new Date(createdAt).getTime() < SESSION_FRESH_AGE * 1000
}

export async function generateMetadata() {
  const { t } = await getI18n()
  return { title: `${t("account.title")} · Suzaire` }
}

export default async function AccountPage() {
  const { t } = await getI18n()
  const { env } = await getCloudflareContext({ async: true })
  const session = await makeAuth(env).api.getSession({ headers: await headers() })
  if (!session) redirect("/sign-in")
  const [credential] = await drizzle(env.DB)
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, session.user.id), eq(account.providerId, "credential")))
  const fresh = isFresh(session.session.createdAt)

  return (
    <>
      <AppHeader />
      <main className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-6 sm:px-6">
        <Card>
          <CardHeader>
            <CardTitle>{t("account.title")}</CardTitle>
            <CardDescription>
              {t("account.signedInAs", { name: session.user.name, email: session.user.email })}
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm">
            <Link href="/privacy" className="underline underline-offset-4">
              {t("privacyLink")}
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t("account.delete.heading")}</CardTitle>
            <CardDescription>{t("account.delete.intro")}</CardDescription>
          </CardHeader>
          <CardContent>
            <DeleteAccount
              email={session.user.email}
              hasPassword={Boolean(credential)}
              github={githubConfigured(env)}
              fresh={fresh}
            />
          </CardContent>
        </Card>
      </main>
    </>
  )
}
