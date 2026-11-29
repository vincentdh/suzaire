import Link from "next/link"

import { getI18n } from "@/lib/i18n/server.ts"

/** Bottom of the signed-in pages: the privacy policy link. */
export async function AppFooter() {
  const { t } = await getI18n()
  return (
    <footer className="mx-auto max-w-7xl px-4 pb-6 text-xs text-muted-foreground sm:px-6">
      <Link href="/privacy" className="underline underline-offset-4">
        {t("privacyLink")}
      </Link>
    </footer>
  )
}
