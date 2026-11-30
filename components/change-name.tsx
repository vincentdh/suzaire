"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { authClient } from "@/lib/auth-client.ts"

const MAX_NAME_LENGTH = 100

/** "My account": change the display name. */
export function ChangeName({ name }: { name: string }) {
  const { t } = useTranslation()
  const router = useRouter()
  const [value, setValue] = React.useState(name)
  const [saved, setSaved] = React.useState(name)
  const [state, setState] = React.useState<"idle" | "busy" | "done" | "error">("idle")

  const trimmed = value.trim()
  const changed = trimmed !== saved

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!trimmed || !changed || state === "busy") return
    setState("busy")
    const result = await authClient.updateUser({ name: trimmed })
    if (result.error) {
      setState("error")
      return
    }
    setSaved(trimmed)
    setValue(trimmed)
    setState("done")
    router.refresh()
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="account-name">{t("account.name.label")}</Label>
        <Input
          id="account-name"
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            setState("idle")
          }}
          maxLength={MAX_NAME_LENGTH}
          autoComplete="name"
          required
        />
      </div>
      {state === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {t("account.name.failed")}
        </p>
      )}
      {state === "done" && <p role="status" className="text-sm text-muted-foreground">{t("account.name.saved")}</p>}
      <div>
        <Button type="submit" disabled={!trimmed || !changed || state === "busy"}>
          {state === "busy" ? t("account.name.saving") : t("account.name.save")}
        </Button>
      </div>
    </form>
  )
}
