"use client"

import * as React from "react"
import { PlusIcon } from "lucide-react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useTranslation } from "react-i18next"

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

const SORT_VALUES = ["updated", "seen", "salary", "employer"] as const

export function Toolbar() {
  const { t } = useTranslation()
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const SORTS = SORT_VALUES.map((value) => ({ value, label: t(`sort.${value}`) }))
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
        placeholder={t("search.placeholder")}
        aria-label={t("search.label")}
        className="w-full sm:w-72"
      />
      <Select
        items={SORTS}
        value={params.get("sort") ?? "updated"}
        onValueChange={(v) => push({ sort: v === "updated" ? null : (v as string) })}
      >
        <SelectTrigger aria-label={t("sort.label")}>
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
              {t("addOffer")}
            </Button>
          }
        />
      </div>
    </div>
  )
}
