"use client"

import * as React from "react"
import { ExternalLinkIcon, PencilIcon, TriangleAlertIcon } from "lucide-react"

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
  LANGUAGES,
  WORK_MODES,
  isSent,
  statusLabel,
  type Offer,
  type OfferEvent,
} from "@/lib/constants.ts"
import { formatSalary } from "@/lib/format.ts"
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
  open,
  onOpenChange,
}: {
  offer: Offer
  events: OfferEvent[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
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
          <DialogDescription>{offer.title || "Title not specified"}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("border px-2 py-0.5", chipColor(offer.status, true))}>
            {statusLabel(offer.status)}
          </span>
        </div>

        {offer.blocker && (
          <p className="flex items-start gap-1.5 border border-amber-500/50 bg-amber-500/10 px-2 py-1.5 text-amber-700 dark:text-amber-300">
            <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>
              <span className="font-medium">Blocked: </span>
              {offer.blocker}
            </span>
          </p>
        )}

        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Detail label="Work mode">
            {offer.work_mode && WORK_MODES.find((w) => w.code === offer.work_mode)?.label}
          </Detail>
          <Detail label="Location">{offer.location}</Detail>
          <Detail label="Job type">{offer.job_type}</Detail>
          <Detail label="Salary">{formatSalary(offer)}</Detail>
          <Detail label="Language">
            {offer.language && LANGUAGES.find((l) => l.code === offer.language)?.label}
          </Detail>
          <Detail label="Source">{offer.source}</Detail>
          <Detail label="Seen on">
            {offer.seen_at && <span className="font-mono">{offer.seen_at}</span>}
          </Detail>
          {isSent(offer.status) && (
            <Detail label="Sent on">
              {offer.sent_at && <span className="font-mono">{offer.sent_at}</span>}
            </Detail>
          )}
          <Detail label="Updated">
            <span className="font-mono">{offer.updated_at}</span>
          </Detail>
          <Detail label="Folder">{offer.folder}</Detail>
        </dl>

        {offer.notes && (
          <div className="grid gap-1.5">
            <h3 className="font-medium">Notes</h3>
            <p className="whitespace-pre-wrap">{offer.notes}</p>
          </div>
        )}

        <OfferHistory events={events} />

        <DialogFooter>
          <OfferDialog
            offer={offer}
            events={events}
            trigger={
              <Button variant="outline">
                <PencilIcon />
                Edit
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
              View offer
            </a>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
