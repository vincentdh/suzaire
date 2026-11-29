import { UserIcon } from "lucide-react"
import Image from "next/image"
import Link from "next/link"

import { LanguageSwitcher } from "@/components/language-switcher"
import { SignOutButton } from "@/components/sign-out-button"
import { Button } from "@/components/ui/button"
import { ThemeToggle } from "@/components/theme-toggle"
import logo from "@/assets/logo.svg"
import logoWhite from "@/assets/logo-white.svg"
import { getI18n } from "@/lib/i18n/server.ts"

/** Top bar with the logo; the white version is shown in dark mode. */
export async function AppHeader() {
  const { t } = await getI18n()
  return (
    <header className="border-b">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <h1>
          <Link
            href="/"
            className="block outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Image
              src={logo}
              alt="Suzaire"
              priority
              className="h-9 w-auto dark:hidden"
            />
            <Image
              src={logoWhite}
              alt="Suzaire"
              priority
              className="hidden h-9 w-auto dark:block"
            />
          </Link>
        </h1>
        <div className="flex items-center gap-1">
          <LanguageSwitcher />
          <ThemeToggle />
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("account.title")}
            title={t("account.title")}
            render={<Link href="/account" />}
            nativeButton={false}
          >
            <UserIcon />
          </Button>
          <SignOutButton />
        </div>
      </div>
    </header>
  )
}
