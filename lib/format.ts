// Display helpers. Client-safe (no server imports).

import type { Offer } from "./constants.ts"

/** "60 – 80 k$", "75 k$" or null. */
export function formatSalary(o: Offer): string | null {
  const k = (n: number) => Math.round(n / 1000)
  if (o.salary_min && o.salary_max && o.salary_min !== o.salary_max) {
    return `${k(o.salary_min)} – ${k(o.salary_max)} k$`
  }
  const one = o.salary_min ?? o.salary_max
  return one ? `${k(one)} k$` : null
}
