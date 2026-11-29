"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useTranslation } from "react-i18next"

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"

export type Chip = {
  key: string
  label: string
  count: number
  href: string
  current: boolean
  /** Amber when count > 0 (Blocked). */
  warn?: boolean
  /** Status color (border, and fill when selected). */
  colorClass?: string
}

export type FilterTab = {
  value: string
  label: string
  count: number
  href: string
  chips: Chip[]
}

/** Two tabs (Job offers, Applications); the URL holds the state, the server renders the list. */
export function FilterTabs({
  value,
  tabs,
  children,
}: {
  value: string
  tabs: FilterTab[]
  children: React.ReactNode
}) {
  const { t } = useTranslation()
  const router = useRouter()
  const [pending, startTransition] = React.useTransition()

  return (
    <Tabs
      value={value}
      onValueChange={(next) => {
        const tab = tabs.find((t) => t.value === next)
        if (tab) startTransition(() => router.push(tab.href, { scroll: false }))
      }}
    >
      <TabsList>
        {tabs.map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value} className="px-3">
            {tab.label} <span className="opacity-70">{tab.count}</span>
          </TabsTrigger>
        ))}
      </TabsList>
      {tabs.map((tab) => (
        <TabsContent
          key={tab.value}
          value={tab.value}
          className={cn("flex flex-col gap-4", pending && "opacity-60")}
        >
          <nav aria-label={t("filter.label")} className="flex flex-wrap gap-1">
            {tab.chips.map((chip) => (
              <Link
                key={chip.key}
                href={chip.href}
                scroll={false}
                aria-pressed={chip.key === "all" ? undefined : chip.current}
                aria-current={chip.key === "all" && chip.current ? "page" : undefined}
                className={cn(
                  "border px-2 py-1 text-xs transition-colors hover:bg-muted",
                  chip.warn && chip.count > 0 && "border-amber-500/60 text-amber-600 dark:text-amber-400",
                  chip.warn && chip.current && "border-amber-500 bg-amber-500/25",
                  chip.colorClass,
                  chip.current &&
                    !chip.colorClass &&
                    !chip.warn &&
                    "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
                )}
              >
                {chip.label} <span className="opacity-70">{chip.count}</span>
              </Link>
            ))}
          </nav>
          {tab.value === value && children}
        </TabsContent>
      ))}
    </Tabs>
  )
}
