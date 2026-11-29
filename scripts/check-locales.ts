// Every key exists in every language, with the same interpolation variables,
// and every status / error code / work mode / language has a translation.
// Run: node scripts/check-locales.ts
import { readFileSync, readdirSync } from "node:fs"

import { STATUS_CODES, WORK_MODES, LANGUAGES } from "../lib/constants.ts"
import { ERROR_MESSAGES } from "../lib/errors.ts"

const root = new URL("../locales/", import.meta.url)
const langs = readdirSync(root)
const problems: string[] = []

function flatten(obj: unknown, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (v && typeof v === "object") Object.assign(out, flatten(v, key))
    else out[key] = String(v)
  }
  return out
}
const vars = (s: string) => [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort().join(",")

const data: Record<string, Record<string, Record<string, string>>> = {}
for (const lng of langs) {
  data[lng] = {}
  for (const file of readdirSync(new URL(`${lng}/`, root))) {
    data[lng][file.replace(".json", "")] = flatten(JSON.parse(readFileSync(new URL(`${lng}/${file}`, root), "utf8")))
  }
}

const base = data.en
for (const lng of langs) {
  for (const ns of new Set([...Object.keys(base), ...Object.keys(data[lng])])) {
    const a = base[ns] ?? {}
    const b = data[lng][ns] ?? {}
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(key in b)) problems.push(`${lng}/${ns}: missing "${key}"`)
      else if (!(key in a)) problems.push(`${lng}/${ns}: extra "${key}" (not in en)`)
      else if (vars(a[key]) !== vars(b[key])) problems.push(`${lng}/${ns}: "${key}" variables differ from en`)
      else if (!b[key].trim()) problems.push(`${lng}/${ns}: "${key}" is empty`)
    }
  }
  const need = (ns: string, key: string) => {
    if (!data[lng][ns]?.[key]) problems.push(`${lng}/${ns}: missing "${key}" (from constants)`)
  }
  for (const c of STATUS_CODES) {
    need("statuses", `${c}.label`)
    need("statuses", `${c}.hint`)
  }
  for (const c of Object.keys(ERROR_MESSAGES)) need("errors", c)
  for (const w of WORK_MODES) need("offers", `workModes.${w.code}`)
  for (const l of LANGUAGES) need("offers", `languages.${l.code}`)
  for (const k of ["created", "status", "reason", "blocker_set", "blocker_lifted", "sent_set", "sent_cleared", "fields"]) need("history", k)
}

if (problems.length) {
  console.error(problems.join("\n"))
  process.exit(1)
}
console.log(`locales OK: ${langs.join(", ")}`)
