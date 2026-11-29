"use client"

import * as React from "react"
import { ExternalLinkIcon, PencilIcon, TriangleAlertIcon } from "lucide-react"
import { useTranslation } from "react-i18next"

import { CoverLetter } from "@/components/cover-letter"
import { OfferHistory } from "@/components/offer-history"
import { OfferDialog } from "@/components/offer-dialog"
import { Button, buttonVariants } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  isSent,
  type Offer,
  type OfferDocument,
  type OfferEvent,
} from "@/lib/constants.ts"
import { formatDate, formatSalary } from "@/lib/format.ts"
import { chipColor } from "@/lib/status-colors.ts"
import { cn } from "@/lib/utils"

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children || <span className="text-muted-foreground">—</span>}</dd>
    </div>
  )
}

/** Read-only view of an offer: every field, the notes and the history. */
export function OfferDetails({
  offer,
  events,
  letter,
  open,
  onOpenChange,
}: {
  offer: Offer
  events: OfferEvent[]
  letter: OfferDocument | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t, i18n } = useTranslation(["offers", "statuses", "common"])
  const locale = i18n.language
  const date = (v: string | null) => v && <span className="font-mono">{formatDate(v, locale)}</span>
  // Focus the title on open, so the dialog opens scrolled to the top.
  const titleRef = React.useRef<HTMLHeadingElement>(null)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl" initialFocus={titleRef}>
        <DialogHeader>
          <DialogTitle ref={titleRef} tabIndex={-1} className="outline-none">
            <span className="mr-1.5 font-mono font-normal text-muted-foreground">#{offer.id}</span>
            {offer.employer}
          </DialogTitle>
          <DialogDescription>{offer.title || t("offers:untitled")}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("border px-2 py-0.5", chipColor(offer.status, true))}>
            {t(`statuses:${offer.status}.label`)}
          </span>
        </div>

        {offer.blocker && (
          <p className="flex items-start gap-1.5 border border-amber-500/50 bg-amber-500/10 px-2 py-1.5 text-amber-700 dark:text-amber-300">
            <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>
              <span className="font-medium">{t("offers:blocked")}</span>
              {offer.blocker}
            </span>
          </p>
        )}

        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Detail label={t("offers:fields.work_mode")}>
            {offer.work_mode && t(`offers:workModes.${offer.work_mode}`)}
          </Detail>
          <Detail label={t("offers:fields.location")}>{offer.location}</Detail>
          <Detail label={t("offers:fields.job_type")}>{offer.job_type}</Detail>
          <Detail label={t("offers:fields.salary")}>{formatSalary(offer, locale)}</Detail>
          <Detail label={t("offers:fields.language")}>
            {offer.language && t(`offers:languages.${offer.language}`)}
          </Detail>
          <Detail label={t("offers:fields.source")}>{offer.source}</Detail>
          <Detail label={t("offers:fields.seen_at")}>
            {date(offer.seen_at)}
          </Detail>
          {isSent(offer.status) && (
            <Detail label={t("offers:fields.sent_at")}>
              {date(offer.sent_at)}
            </Detail>
          )}
          <Detail label={t("offers:fields.updated_at")}>
            {date(offer.updated_at)}
          </Detail>
          <Detail label={t("offers:fields.folder")}>{offer.folder}</Detail>
        </dl>

        {offer.notes && (
          <div className="grid gap-1.5">
            <h3 className="font-medium">{t("offers:notes")}</h3>
            <p className="whitespace-pre-wrap">{offer.notes}</p>
          </div>
        )}

        <CoverLetter offerId={offer.id} letter={letter} />

        <OfferHistory events={events} />

        <DialogFooter>
          <OfferDialog
            offer={offer}
            events={events}
            letter={letter}
            trigger={
              <Button variant="outline">
                <PencilIcon />
                {t("offers:edit")}
              </Button>
            }
          />
          {offer.url && (
            <a
              href={offer.url}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants()}
            >
              <ExternalLinkIcon />
              {t("offers:viewOffer")}
            </a>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
