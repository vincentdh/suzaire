"use client"

import * as React from "react"
import { PlusIcon } from "lucide-react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"

import { OfferDialog } from "@/components/offer-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

const SORTS = [
  { value: "updated", label: "Recently updated" },
  { value: "seen", label: "Recently seen" },
  { value: "salary", label: "Salary" },
  { value: "employer", label: "Employer (A-Z)" },
]

export function Toolbar() {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [q, setQ] = React.useState(params.get("q") ?? "")

  const push = React.useCallback(
    (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString())
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value)
        else next.delete(key)
      }
      const qs = next.toString()
      router.replace(qs ? `${pathname}?${qs}` : pathname)
    },
    [params, pathname, router]
  )

  // Search as you type, with a short delay.
  React.useEffect(() => {
    if (q === (params.get("q") ?? "")) return
    const timer = setTimeout(() => push({ q: q.trim() || null }), 250)
    return () => clearTimeout(timer)
  }, [q, params, push])

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search (#number, employer, title, notes, location)"
        aria-label="Search"
        className="w-full sm:w-72"
      />
      <Select
        items={SORTS}
        value={params.get("sort") ?? "updated"}
        onValueChange={(v) => push({ sort: v === "updated" ? null : (v as string) })}
      >
        <SelectTrigger aria-label="Sort">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SORTS.map((s) => (
            <SelectItem key={s.value} value={s.value}>
              {s.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="ml-auto flex gap-2">
        <OfferDialog
          trigger={
            <Button>
              <PlusIcon />
              Add an offer
            </Button>
          }
        />
      </div>
    </div>
  )
}
