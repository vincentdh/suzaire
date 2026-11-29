"use client"

import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import { authClient } from "@/lib/auth-client.ts"

/**
 * Allow or deny an OAuth client (MCP). The auth client adds the signed request
 * from the page URL (`oauth_query`) and follows the redirect Better Auth returns
 * (the client's redirect URI, with a code or `access_denied`).
 */
export function ConsentForm() {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function decide(accept: boolean) {
    setBusy(true)
    setError(null)
    const result = await authClient.oauth2.consent({ accept })
    if (result.error) {
      setBusy(false)
      setError(result.error.message ?? t("unexpectedError"))
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={() => decide(false)}>
          {t("consent.deny")}
        </Button>
        <Button disabled={busy} onClick={() => decide(true)}>
          {t("consent.allow")}
        </Button>
      </div>
    </div>
  )
}
