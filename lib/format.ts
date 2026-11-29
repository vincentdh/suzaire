// Display helpers. Client-safe (no server imports).

import { statusLabel } from "./constants.ts"
import type { Offer, OfferEvent } from "./constants.ts"

/** "60 – 80 k$", "75 k$" or null. */
export function formatSalary(o: Offer): string | null {
  const k = (n: number) => Math.round(n / 1000)
  if (o.salary_min && o.salary_max && o.salary_min !== o.salary_max) {
    return `${k(o.salary_min)} – ${k(o.salary_max)} k$`
  }
  const one = o.salary_min ?? o.salary_max
  return one ? `${k(one)} k$` : null
}

/** English rendering of a history event. The i18n track replaces it with translation keys. */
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
    case "fields":
      return `Fields changed: ${e.data.fields.join(", ")}`
    case "legacy":
      return e.data.body
  }
}
