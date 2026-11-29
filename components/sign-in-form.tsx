"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { authClient } from "@/lib/auth-client.ts"

/** Email and password sign-in, sign-up when allowed, GitHub when configured. */
export function SignInForm({
  signUpAllowed,
  github,
}: {
  signUpAllowed: boolean
  github: boolean
}) {
  const router = useRouter()
  const { t } = useTranslation()
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(form: FormData) {
    setError(null)
    setBusy(true)
    const email = String(form.get("email") ?? "")
    const password = String(form.get("password") ?? "")
    const result =
      mode === "sign-up"
        ? await authClient.signUp.email({
            email,
            password,
            name: String(form.get("name") ?? "") || email,
            // Dates and times follow the user's zone; the server checks it.
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          })
        : await authClient.signIn.email({ email, password })
    setBusy(false)
    if (result.error) {
      setError(result.error.message ?? t("unexpectedError"))
      return
    }
    // In an OAuth flow (MCP client), Better Auth answers with the next step of
    // the authorization request (consent page or the client's redirect URI),
    // and the auth client navigates there itself.
    const data = result.data as { redirect?: boolean } | null
    if (data?.redirect) return
    router.replace("/")
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-4">
      <form action={submit} className="flex flex-col gap-3">
        {mode === "sign-up" && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="name">{t("auth.name")}</Label>
            <Input id="name" name="name" autoComplete="name" required />
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="email">{t("auth.email")}</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="password">{t("auth.password")}</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
            minLength={mode === "sign-up" ? 10 : undefined}
            required
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {mode === "sign-up" ? t("auth.createAccount") : t("auth.signIn")}
        </Button>
      </form>

      {github && (
        <Button
          variant="outline"
          type="button"
          onClick={() => authClient.signIn.social({ provider: "github", callbackURL: "/", errorCallbackURL: "/sign-in" })}
        >
          {t("auth.github")}
        </Button>
      )}

      {signUpAllowed && (
        <Button
          variant="link"
          type="button"
          onClick={() => {
            setError(null)
            setMode(mode === "sign-in" ? "sign-up" : "sign-in")
          }}
        >
          {mode === "sign-in" ? t("auth.noAccount") : t("auth.haveAccount")}
        </Button>
      )}
    </div>
  )
}
