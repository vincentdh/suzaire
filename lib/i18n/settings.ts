// i18n settings and resources. Client-safe: no server imports.

import { createInstance, type i18n, type Resource } from "i18next"

import enCommon from "../../locales/en/common.json"
import enOffers from "../../locales/en/offers.json"
import enStatuses from "../../locales/en/statuses.json"
import enErrors from "../../locales/en/errors.json"
import enHistory from "../../locales/en/history.json"
import enPrivacy from "../../locales/en/privacy.json"
import frCommon from "../../locales/fr/common.json"
import frOffers from "../../locales/fr/offers.json"
import frStatuses from "../../locales/fr/statuses.json"
import frErrors from "../../locales/fr/errors.json"
import frHistory from "../../locales/fr/history.json"
import frPrivacy from "../../locales/fr/privacy.json"

export const LOCALES = ["en", "fr"] as const
export type Locale = (typeof LOCALES)[number]
export const FALLBACK_LOCALE: Locale = "en"
export const LOCALE_COOKIE = "lang"
export const NAMESPACES = ["common", "offers", "statuses", "errors", "history", "privacy"] as const

export const RESOURCES: Resource = {
  en: { common: enCommon, offers: enOffers, statuses: enStatuses, errors: enErrors, history: enHistory, privacy: enPrivacy },
  fr: { common: frCommon, offers: frOffers, statuses: frStatuses, errors: frErrors, history: frHistory, privacy: frPrivacy },
}

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value)
}

/** Best supported locale for an Accept-Language header, or the fallback. */
export function negotiateLocale(header: string | null | undefined): Locale {
  if (!header) return FALLBACK_LOCALE
  const ranked = header
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";")
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="))
      return { tag: tag.toLowerCase(), q: q ? Number(q.slice(2)) : 1 }
    })
    .filter((x) => x.tag && Number.isFinite(x.q) && x.q > 0)
    .sort((a, b) => b.q - a.q)
  for (const { tag } of ranked) {
    const base = tag.split("-")[0]
    if (isLocale(base)) return base
  }
  return FALLBACK_LOCALE
}

/** A fresh instance (never shared between requests: a Worker serves many users). */
export function createI18n(lng: Locale): i18n {
  const instance = createInstance()
  void instance.init({
    lng,
    fallbackLng: FALLBACK_LOCALE,
    supportedLngs: [...LOCALES],
    resources: RESOURCES,
    ns: [...NAMESPACES],
    defaultNS: "common",
    interpolation: { escapeValue: false },
    initAsync: false,
    returnNull: false,
  })
  return instance
}
