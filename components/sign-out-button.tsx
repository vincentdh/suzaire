"use client"

import { LogOutIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useTranslation } from "react-i18next"

import { Button } from "@/components/ui/button"
import { authClient } from "@/lib/auth-client.ts"

export function SignOutButton() {
  const router = useRouter()
  const { t } = useTranslation()
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={t("auth.signOut")}
      title={t("auth.signOut")}
      onClick={async () => {
        await authClient.signOut()
        router.replace("/sign-in")
        router.refresh()
      }}
    >
      <LogOutIcon />
    </Button>
  )
}
