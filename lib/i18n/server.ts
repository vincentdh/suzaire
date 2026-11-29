// Server-side i18n: the locale of the request and a fresh i18next instance per request.

import { cache } from "react"
import { cookies, headers } from "next/headers"

import {
  LOCALE_COOKIE,
  createI18n,
  isLocale,
  negotiateLocale,
  type Locale,
} from "./settings.ts"

/** `lang` cookie, otherwise Accept-Language, otherwise English. */
export const getLocale = cache(async (): Promise<Locale> => {
  const saved = (await cookies()).get(LOCALE_COOKIE)?.value
  if (isLocale(saved)) return saved
  return negotiateLocale((await headers()).get("accept-language"))
})

/** One instance per request (memoized by React for the duration of the render). */
export const getI18n = cache(async () => {
  const lng = await getLocale()
  const i18n = createI18n(lng)
  return { i18n, lng, t: i18n.t.bind(i18n) }
})
