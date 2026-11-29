"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { authClient } from "@/lib/auth-client.ts"

/**
 * "Delete my account": a dialog that asks to type the email address, then the
 * password (accounts that have one) or a recent sign-in (GitHub-only accounts:
 * Better Auth's fresh-session check, see lib/auth-config.ts).
 */
export function DeleteAccount({
  email,
  hasPassword,
  github,
  fresh,
}: {
  email: string
  hasPassword: boolean
  /** GitHub sign-in is available (to sign in again). */
  github: boolean
  /** The session is recent enough to delete without a password. */
  fresh: boolean
}) {
  const { t } = useTranslation()
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [typed, setTyped] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [stale, setStale] = React.useState(!hasPassword && !fresh)
  const [busy, setBusy] = React.useState(false)

  const confirmed = typed.trim().toLowerCase() === email.toLowerCase()

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!confirmed || busy) return
    setError(null)
    setBusy(true)
    const result = await authClient.deleteUser(hasPassword ? { password } : {})
    setBusy(false)
    if (result.error) {
      if (result.error.code === "SESSION_EXPIRED") setStale(true)
      else if (result.error.code === "INVALID_PASSWORD") setError(t("account.delete.wrongPassword"))
      else setError(t("account.delete.failed"))
      return
    }
    router.replace("/sign-in?deleted=1")
    router.refresh()
  }

  function signInAgain() {
    authClient.signIn.social({ provider: "github", callbackURL: "/account" })
  }

  return (
    <>
      <Button variant="destructive" onClick={() => setOpen(true)}>
        {t("account.delete.button")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (!next) {
            setTyped("")
            setPassword("")
            setError(null)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("account.delete.title")}</DialogTitle>
            <DialogDescription>{t("account.delete.warning")}</DialogDescription>
          </DialogHeader>
          {stale ? (
            <div className="grid gap-3 text-sm">
              <p>{t("account.delete.reauth")}</p>
              {github && (
                <Button variant="outline" onClick={signInAgain}>
                  {t("account.delete.reauthGithub")}
                </Button>
              )}
            </div>
          ) : (
            <form id="delete-account" onSubmit={submit} className="grid gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="delete-email">{t("account.delete.typeEmail", { email })}</Label>
                <Input
                  id="delete-email"
                  autoComplete="off"
                  autoFocus
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                />
              </div>
              {hasPassword && (
                <div className="grid gap-1.5">
                  <Label htmlFor="delete-password">{t("account.delete.password")}</Label>
                  <Input
                    id="delete-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
              )}
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </form>
          )}
          {!stale && (
            <DialogFooter>
              <Button
                type="submit"
                form="delete-account"
                variant="destructive"
                disabled={!confirmed || (hasPassword && !password) || busy}
              >
                {busy ? t("account.delete.deleting") : t("account.delete.confirm")}
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
