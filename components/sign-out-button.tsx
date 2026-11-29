"use client"

import { LogOutIcon } from "lucide-react"
import { useRouter } from "next/navigation"

import { Button } from "@/components/ui/button"
import { authClient } from "@/lib/auth-client.ts"

export function SignOutButton() {
  const router = useRouter()
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Sign out"
      title="Sign out"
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
