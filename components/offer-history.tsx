import { BotIcon } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Badge } from "@/components/ui/badge"
import type { OfferEvent } from "@/lib/constants.ts"
import { formatDate } from "@/lib/format.ts"

/** An offer's history, oldest first; events done through the MCP get an "AI" badge. */
export function OfferHistory({ events }: { events: OfferEvent[] }) {
  const { t, i18n } = useTranslation(["history", "statuses", "offers"])
  const locale = i18n.language
  const status = (code: string) => t(`statuses:${code}.label`, { defaultValue: code })

  function describe(e: OfferEvent): string {
    switch (e.kind) {
      case "created":
        return t("history:created", { status: status(e.data.status) })
      case "status":
        return t("history:status", { from: status(e.data.from), to: status(e.data.to) })
      case "note":
      case "legacy":
        return e.data.body
      case "reason":
        return t("history:reason", { body: e.data.body })
      case "blocker_set":
        return t("history:blocker_set", { blocker: e.data.blocker })
      case "blocker_lifted":
        return t("history:blocker_lifted")
      case "sent_set":
        return t("history:sent_set", { date: formatDate(e.data.date, locale) })
      case "sent_cleared":
        return t("history:sent_cleared")
      case "letter_added":
      case "letter_replaced":
      case "letter_removed":
        return t(`history:${e.kind}`, { filename: e.data.filename })
      case "fields":
        return t("history:fields", {
          fields: e.data.fields
            .map((f) => t(`offers:fields.${f}`, { defaultValue: f }))
            .join(", "),
        })
    }
  }

  if (events.length === 0) return null
  return (
    <div className="grid gap-1.5">
      <h3 className="font-medium">{t("history:title")}</h3>
      <ol className="grid gap-1 text-muted-foreground">
        {events.map((e) => (
          <li key={e.id} className="flex items-baseline gap-1.5">
            <span className="shrink-0 font-mono">{formatDate(e.at, locale, true)}</span>
            {e.actor === "ai" && (
              <Badge variant="outline" className="shrink-0" title={t("history:aiTitle")}>
                <BotIcon />
                {t("history:ai")}
              </Badge>
            )}
            <span>— {describe(e)}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
