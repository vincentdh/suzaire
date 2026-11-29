// Translates a failed Server Action result by its error code. Client-safe.

import type { TFunction } from "i18next"

type Failure = { error: string; code?: string; params?: Record<string, string | number> }

/** By `code` and `params`, falling back to the English `error`. */
export function translateError(t: TFunction, failure: Failure): string {
  if (!failure.code) return failure.error
  return t(`errors:${failure.code}`, { ...failure.params, defaultValue: failure.error })
}
