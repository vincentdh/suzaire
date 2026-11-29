import { getCloudflareContext } from "@opennextjs/cloudflare"
import { headers } from "next/headers"
import { redirect } from "next/navigation"

import { SignInForm } from "@/components/sign-in-form"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { githubConfigured, makeAuth } from "@/lib/auth.ts"

export const metadata = { title: "Sign in · Suzaire" }

export default async function SignInPage() {
  const { env } = await getCloudflareContext({ async: true })
  const session = await makeAuth(env).api.getSession({ headers: await headers() })
  if (session) redirect("/")

  return (
    <main className="mx-auto flex min-h-screen max-w-sm items-center px-4">
      <Card className="w-full">
        <CardHeader>
          <CardTitle>Suzaire</CardTitle>
          <CardDescription>Sign in to track your job offers.</CardDescription>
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
