// Display helpers. Client-safe (no server imports).

import { statusLabel } from "./constants.ts"
import type { Offer, OfferEvent } from "./constants.ts"

/** "60 – 80 k$", "75 k$" or null; numbers formatted for the locale. */
export function formatSalary(o: Offer, locale = "en"): string | null {
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 })
  const k = (n: number) => nf.format(Math.round(n / 1000))
  if (o.salary_min && o.salary_max && o.salary_min !== o.salary_max) {
    return `${k(o.salary_min)} – ${k(o.salary_max)} k$`
  }
  const one = o.salary_min ?? o.salary_max
  return one ? `${k(one)} k$` : null
}

/**
 * Date ("YYYY-MM-DD") or date and time ("YYYY-MM-DD HH:MM", with a "T" or not)
 * in local time, formatted for the locale. The value is already local, so the
 * parts are read as is: no time zone conversion.
 */
export function formatDate(value: string, locale = "en", withTime = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(value)
  if (!m) return value
  const [y, mo, d, h, mi] = m.slice(1).map((x) => (x === undefined ? 0 : Number(x)))
  const date = new Date(Date.UTC(y, mo - 1, d, h, mi))
  const hasTime = withTime && m[4] !== undefined
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    ...(hasTime ? { timeStyle: "short" } : {}),
    timeZone: "UTC",
  }).format(date)
}

/** English rendering of a history event, for non-UI use. The UI renders events through translation keys (components/offer-history.tsx). */
export function describeEvent(e: OfferEvent): string {
  switch (e.kind) {
    case "created":
      return `Added with status "${statusLabel(e.data.status)}"`
    case "status":
      return `${statusLabel(e.data.from)} → ${statusLabel(e.data.to)}`
    case "note":
      return e.data.body
    case "reason":
      return `Reason: ${e.data.body}`
    case "blocker_set":
      return `Blocker: ${e.data.blocker}`
    case "blocker_lifted":
      return "Blocker lifted"
    case "sent_set":
      return `Sent on ${e.data.date}`
    case "sent_cleared":
      return "Sent date cleared"
    case "letter_added":
      return `Cover letter added: ${e.data.filename}`
    case "letter_replaced":
      return `Cover letter replaced: ${e.data.filename}`
    case "letter_removed":
      return `Cover letter removed: ${e.data.filename}`
    case "fields":
      return `Fields changed: ${e.data.fields.join(", ")}`
    case "legacy":
      return e.data.body
  }
}
