"use client"

import * as React from "react"
import { I18nextProvider } from "react-i18next"

import { createI18n, type Locale } from "@/lib/i18n/settings.ts"

/** Gives client components an i18next instance for the request's language. */
export function I18nProvider({ lng, children }: { lng: Locale; children: React.ReactNode }) {
  const i18n = React.useMemo(() => createI18n(lng), [lng])
  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
}
