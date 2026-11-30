"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { authClient } from "@/lib/auth-client.ts"
import { SIGNUP_CODE_COOKIE } from "@/lib/signup-codes.ts"

/** Asks the server whether the code can be used (nothing is used up). */
async function checkCode(code: string): Promise<boolean> {
  try {
    const res = await fetch("/api/auth/signup-code/check", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: code.trim() }),
    })
    return res.ok && ((await res.json()) as { valid?: boolean }).valid === true
  } catch {
    return false
  }
}

/** Keeps the code for the sign-up request (email or the GitHub round trip). The server reads it. */
function setCodeCookie(code: string) {
  const secure = window.location.protocol === "https:" ? "; Secure" : ""
  document.cookie = `${SIGNUP_CODE_COOKIE}=${encodeURIComponent(code.trim())}; Max-Age=600; Path=/; SameSite=Lax${secure}`
}

/** Email and password sign-in, sign-up when allowed, GitHub when configured. */
export function SignInForm({ github }: { github: boolean }) {
  const router = useRouter()
  const { t } = useTranslation()
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState("")

  async function submit(form: FormData) {
    setError(null)
    setBusy(true)
    const email = String(form.get("email") ?? "")
    const password = String(form.get("password") ?? "")
    if (mode === "sign-up") {
      // Checked here first, and again by the server when the account is created.
      if (!(await checkCode(code))) {
        setBusy(false)
        setError(t("auth.errors.invalid_signup_code"))
        return
      }
      setCodeCookie(code)
    }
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
      setError(
        result.error.code === "INVALID_SIGNUP_CODE"
          ? t("auth.errors.invalid_signup_code")
          : (result.error.message ?? t("unexpectedError"))
      )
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
          <>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="code">{t("auth.signupCode")}</Label>
              <Input
                id="code"
                name="code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                required
              />
              <p className="text-xs text-muted-foreground">{t("auth.signupCodeHint")}</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="name">{t("auth.name")}</Label>
              <Input id="name" name="name" autoComplete="name" required />
            </div>
          </>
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
          disabled={busy}
          onClick={async () => {
            // Creating an account through GitHub needs the code too (checked
            // before leaving, and again when the account is created); an existing account does not.
            if (mode === "sign-up") {
              setError(null)
              setBusy(true)
              const ok = await checkCode(code)
              setBusy(false)
              if (!ok) return setError(t("auth.errors.invalid_signup_code"))
              setCodeCookie(code)
            }
            authClient.signIn.social({ provider: "github", callbackURL: "/", errorCallbackURL: "/sign-in" })
          }}
        >
          {t("auth.github")}
        </Button>
      )}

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
    </div>
  )
}
