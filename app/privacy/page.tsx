import Link from "next/link"

import { LanguageSwitcher } from "@/components/language-switcher"
import { ThemeToggle } from "@/components/theme-toggle"
import { getI18n } from "@/lib/i18n/server.ts"

// Public (left out of proxy.ts): readable before signing in.
// The text is in locales/{en,fr}/privacy.json; bracketed parts are placeholders
// still to be completed (listed in docs/privacy-todo.md) and are highlighted.

/** Date of the last change to the policy text (YYYY-MM-DD). */
const LAST_UPDATED = "2026-11-29"

type Section = { title: string; paragraphs?: string[]; items?: string[] }

export async function generateMetadata() {
  const { t } = await getI18n()
  return { title: `${t("privacy:title")} · Suzaire` }
}

/** The text with every `[…]` placeholder highlighted. */
function WithPlaceholders({ text }: { text: string }) {
  return text.split(/(\[[^\]]+\])/).map((part, i) =>
    part.startsWith("[") && part.endsWith("]") ? (
      <mark key={i} className="bg-amber-200 px-0.5 text-amber-950 dark:bg-amber-900 dark:text-amber-50">
        {part}
      </mark>
    ) : (
      part
    )
  )
}

export default async function PrivacyPage() {
  const { t, lng } = await getI18n()
  const sections = t("privacy:sections", { returnObjects: true }) as Section[]
  const date = new Intl.DateTimeFormat(lng, { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(`${LAST_UPDATED}T00:00:00Z`)
  )

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6">
      <div className="flex items-center justify-between gap-4">
        <Link href="/" className="text-sm underline underline-offset-4">
          {t("privacy:back")}
        </Link>
        <div className="flex items-center gap-1">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </div>
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">{t("privacy:title")}</h1>
        <p className="text-sm text-muted-foreground">{t("privacy:updated", { date })}</p>
        <p role="note" className="border border-amber-500/60 bg-amber-50 px-3 py-2 text-sm dark:bg-amber-950/40">
          {t("privacy:draft")}
        </p>
      </header>
      {sections.map((section) => (
        <section key={section.title} className="flex flex-col gap-2 text-sm leading-relaxed">
          <h2 className="text-base font-semibold">{section.title}</h2>
          {section.paragraphs?.map((p) => (
            <p key={p}>
              <WithPlaceholders text={p} />
            </p>
          ))}
          {section.items && (
            <ul className="ml-5 list-disc space-y-1">
              {section.items.map((item) => (
                <li key={item}>
                  <WithPlaceholders text={item} />
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </main>
  )
}
