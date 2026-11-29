import { Suspense } from "react"
import { connection } from "next/server"

import { AppFooter } from "@/components/app-footer"
import { AppHeader } from "@/components/app-header"
import { FilterTabs, type Chip, type FilterTab } from "@/components/filter-tabs"
import { OfferCard } from "@/components/offer-card"
import { Toolbar } from "@/components/toolbar"
import { APPLICATION_STATUSES, OFFER_STATUSES } from "@/lib/constants.ts"
import { getI18n } from "@/lib/i18n/server.ts"
import { chipColor } from "@/lib/status-colors.ts"
import { listCoverLetters } from "@/lib/documents.ts"
import { getCtx } from "@/lib/request-context.ts"
import {
  isStatus,
  listEventsByOffer,
  listOffers,
  statusCounts,
  type ListFilters,
  type StatusCode,
} from "@/lib/offers.ts"

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>
type TabValue = "offers" | "applications"

const GROUPS: Record<TabValue, readonly StatusCode[]> = {
  offers: OFFER_STATUSES,
  applications: APPLICATION_STATUSES,
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

export default async function Page({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  const params = await searchParams
  await connection()

  // Several filters at once: ?status=to_apply,ready (and "blocked").
  const tokens = (first(params.status) ?? "").split(",").filter(Boolean)
  const picked = tokens.filter(isStatus)
  const blockedOnly = tokens.includes("blocked")
  // The tab follows the chosen statuses; "Applications" by default.
  const tab: TabValue =
    picked.length > 0
      ? OFFER_STATUSES.includes(picked[0])
        ? "offers"
        : "applications"
      : first(params.tab) === "offers"
        ? "offers"
        : "applications"
  const statuses = picked.filter((code) => GROUPS[tab].includes(code))
  const sortParam = first(params.sort)
  const sort = (["updated", "seen", "salary", "employer"] as const).find(
    (s) => s === sortParam
  )
  const q = first(params.q)

  const filters: ListFilters = {
    q,
    sort,
    status: statuses.length ? statuses : [...GROUPS[tab]],
    blocked: (blockedOnly && tab === "applications") || undefined,
  }
  const { t } = await getI18n()
  const ctx = await getCtx()
  const offers = await listOffers(ctx, filters)
  const events = await listEventsByOffer(
    ctx,
    offers.map((o) => o.id)
  )
  const letters = await listCoverLetters(
    ctx,
    offers.map((o) => o.id)
  )
  const counts = await statusCounts(ctx)
  const sum = (list: readonly StatusCode[]) =>
    list.reduce((n, s) => n + counts[s], 0)
  const blockedCount = (
    await listOffers(ctx, { status: [...APPLICATION_STATUSES], blocked: true })
  ).length

  const href = (tabValue: TabValue, values: string[] = []) => {
    const next = new URLSearchParams()
    if (tabValue !== "applications") next.set("tab", tabValue)
    if (values.length) next.set("status", values.join(","))
    if (q) next.set("q", q)
    if (sort) next.set("sort", sort)
    const qs = next.toString()
    return qs ? `/?${qs}` : "/"
  }

  // Current selection in the active tab; a chip toggles its value in it.
  const selected = [
    ...statuses,
    ...(blockedOnly && tab === "applications" ? ["blocked"] : []),
  ]
  const toggle = (tabValue: TabValue, value: string) => {
    if (tabValue !== tab) return href(tabValue, [value])
    return href(
      tabValue,
      selected.includes(value)
        ? selected.filter((v) => v !== value)
        : [...selected, value]
    )
  }

  const chipsFor = (tabValue: TabValue): Chip[] => [
    {
      key: "all",
      label: t("all"),
      count: sum(GROUPS[tabValue]),
      href: href(tabValue),
      current: tab === tabValue && selected.length === 0,
    },
    ...GROUPS[tabValue].map((code) => {
      const current = tab === tabValue && statuses.includes(code)
      return {
        key: code,
        label: t(`statuses:${code}.label`),
        count: counts[code],
        href: toggle(tabValue, code),
        current,
        colorClass: chipColor(code, current),
      }
    }),
  ]

  const tabs: FilterTab[] = [
    {
      value: "offers",
      label: t("tabs.offers"),
      count: sum(OFFER_STATUSES),
      href: href("offers"),
      chips: chipsFor("offers"),
    },
    {
      value: "applications",
      label: t("tabs.applications"),
      count: sum(APPLICATION_STATUSES),
      href: href("applications"),
      chips: [
        ...chipsFor("applications"),
        {
          key: "blocked",
          label: t("blocked"),
          count: blockedCount,
          href: toggle("applications", "blocked"),
          current: tab === "applications" && blockedOnly,
          warn: true,
        },
      ],
    },
  ]

  return (
    <>
      <AppHeader />
      <main className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-6 sm:px-6">
        <Suspense>
          <Toolbar />
        </Suspense>

        <FilterTabs value={tab} tabs={tabs}>
          {offers.length === 0 ? (
            <p className="py-12 text-center text-muted-foreground">
              {t("empty")}
            </p>
          ) : (
            <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {offers.map((offer) => (
                <OfferCard
                  key={offer.id}
                  offer={offer}
                  events={events[offer.id]}
                  letter={letters[offer.id] ?? null}
                />
              ))}
            </section>
          )}
        </FilterTabs>
      </main>
      <AppFooter />
    </>
  )
}
