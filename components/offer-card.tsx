"use client"

import * as React from "react"
import { ExternalLinkIcon, SendIcon, TriangleAlertIcon } from "lucide-react"
import { toast } from "sonner"

import { markSentAction, setStatusAction } from "@/app/actions"
import { OfferDetails } from "@/components/offer-details"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { formatSalary } from "@/lib/format.ts"
import { cardColor } from "@/lib/status-colors.ts"
import { cn } from "@/lib/utils"
import {
  LANGUAGES,
  WORK_MODES,
  isSent,
  statusLabel,
  type Offer,
  type OfferEvent,
  type StatusCode,
} from "@/lib/constants.ts"

type NextAction = {
  label: string
  to: StatusCode
  /** Asks for a reason, added to the history. */
  reason?: "required" | "optional"
  variant?: "default" | "outline" | "destructive"
  /** "Sent!" also records today's date. */
  sent?: boolean
}

// Next possible steps for each status. Final statuses have none.
const NEXT: Partial<Record<StatusCode, NextAction[]>> = {
  new: [
    { label: "To review", to: "to_review" },
    { label: "Reject", to: "rejected_human", reason: "required", variant: "destructive" },
  ],
  to_review: [
    { label: "Accept", to: "to_apply" },
    { label: "Reject", to: "rejected_human", reason: "required", variant: "destructive" },
  ],
  to_apply: [{ label: "Ready", to: "ready" }],
  ready: [{ label: "Sent!", to: "sent", sent: true }],
  sent: [
    { label: "Interview", to: "interview" },
    { label: "Declined", to: "declined", reason: "optional", variant: "destructive" },
    { label: "No response", to: "no_response", variant: "outline" },
  ],
  no_response: [
    { label: "Interview", to: "interview" },
    { label: "Declined", to: "declined", reason: "optional", variant: "destructive" },
  ],
  interview: [
    { label: "Offer received", to: "offer" },
    { label: "Declined", to: "declined", reason: "optional", variant: "destructive" },
  ],
}

function ReasonDialog({
  offer,
  action,
  pending,
  onCancel,
  onConfirm,
}: {
  offer: Offer
  action: NextAction | null
  pending: boolean
  onCancel: () => void
  onConfirm: (reason: string) => void
}) {
  const [reason, setReason] = React.useState("")
  const id = `reason-${offer.id}`
  const required = action?.reason === "required"

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (required && !reason.trim()) return
    onConfirm(reason)
  }

  return (
    <Dialog
      open={action !== null}
      onOpenChange={(open) => {
        if (!open) {
          setReason("")
          onCancel()
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            #{offer.id} · {offer.employer} : {action && statusLabel(action.to)}
          </DialogTitle>
          <DialogDescription>
            {required
              ? "Why? The reason is added to the history."
              : "Reason given by the employer, if any (optional). It is added to the history."}
          </DialogDescription>
        </DialogHeader>
        <form id={id} onSubmit={submit} className="grid gap-1.5">
          <Label htmlFor={`${id}-text`}>Reason</Label>
          <Textarea
            id={`${id}-text`}
            rows={3}
            required={required}
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </form>
        <DialogFooter>
          <Button
            type="submit"
            form={id}
            disabled={pending || (required && !reason.trim())}
          >
            {action?.label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function OfferCard({
  offer,
  events,
}: {
  offer: Offer
  events: OfferEvent[]
}) {
  const [detailsOpen, setDetailsOpen] = React.useState(false)
  const [pending, startTransition] = React.useTransition()
  const [asking, setAsking] = React.useState<NextAction | null>(null)

  function run(action: NextAction, reason?: string) {
    startTransition(async () => {
      const result = action.sent
        ? await markSentAction(offer.id)
        : await setStatusAction(offer.id, action.to, reason)
      if (result.ok) {
        toast.success(`${offer.employer}: ${statusLabel(action.to)}`)
        setAsking(null)
      } else {
        toast.error(result.error)
      }
    })
  }

  const actions = NEXT[offer.status] ?? []

  const tags = [
    offer.work_mode &&
      WORK_MODES.find((w) => w.code === offer.work_mode)?.label,
    offer.location,
    offer.job_type,
    formatSalary(offer),
    offer.language && LANGUAGES.find((l) => l.code === offer.language)?.label,
  ].filter(Boolean) as string[]

  return (
    <>
      <ContextMenu>
        {/* "contents": the card stays the grid item; the right-click menu covers the whole card. */}
        <ContextMenuTrigger className="contents select-text">
          <Card
            size="sm"
            data-status={offer.status}
            className={cn(
              "transition-shadow",
              cardColor(offer.status),
              pending && "opacity-60"
            )}
          >
            {/* Clicking the body (not the footer) opens the details; the title is the keyboard target. */}
            <div
              data-slot="card-body"
              className="-my-(--card-spacing) flex flex-1 cursor-pointer flex-col gap-(--card-spacing) py-(--card-spacing)"
              onClick={() => setDetailsOpen(true)}
            >
              <CardHeader>
                <CardTitle>
                  <button
                    type="button"
                    className="text-left outline-none focus-visible:underline"
                    onClick={(e) => {
                      e.stopPropagation()
                      setDetailsOpen(true)
                    }}
                  >
                    <span className="mr-1.5 font-mono font-normal text-muted-foreground">
                      #{offer.id}
                    </span>
                    {offer.employer}
                  </button>
                </CardTitle>
                <CardDescription>
                  {offer.title || "Title not specified"}
                  {/* The border color shows the status; screen readers get it as text. */}
                  <span className="sr-only">
                    {" "}
                    · Status: {statusLabel(offer.status)}
                  </span>
                </CardDescription>
                <CardAction>
                  <span
                    className="font-mono text-muted-foreground"
                    title="Updated"
                  >
                    {offer.updated_at}
                  </span>
                </CardAction>
              </CardHeader>
              <CardContent className="grid gap-2">
                {offer.blocker && (
                  <p
                    role="status"
                    className="flex items-start gap-1.5 border border-amber-500/50 bg-amber-500/10 px-2 py-1.5 text-amber-700 dark:text-amber-300"
                  >
                    <TriangleAlertIcon
                      className="mt-0.5 size-3.5 shrink-0"
                      aria-hidden
                    />
                    <span>
                      <span className="font-medium">Blocked: </span>
                      {offer.blocker}
                    </span>
                  </p>
                )}
                {isSent(offer.status) && offer.sent_at && (
                  <p className="flex items-center gap-1 text-muted-foreground">
                    <SendIcon className="size-3.5" aria-hidden />
                    Sent on{" "}
                    <span className="font-mono">{offer.sent_at}</span>
                  </p>
                )}
                {tags.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {tags.map((t) => (
                      <Badge key={t} variant="secondary">
                        {t}
                      </Badge>
                    ))}
                  </div>
                )}
                {offer.notes && (
                  <p className="text-muted-foreground">{offer.notes}</p>
                )}
              </CardContent>
            </div>
            {actions.length > 0 && (
              <CardFooter className="mt-auto flex-wrap gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {actions.map((action) => (
                    <Button
                      key={action.to}
                      size="sm"
                      variant={action.variant ?? "default"}
                      disabled={pending}
                      onClick={() =>
                        action.reason ? setAsking(action) : run(action)
                      }
                    >
                      {action.sent && <SendIcon />}
                      {action.label}
                    </Button>
                  ))}
                </div>
              </CardFooter>
            )}
          </Card>
        </ContextMenuTrigger>
        <ContextMenuContent>
          {offer.url ? (
            <ContextMenuItem
              render={
                <a href={offer.url} target="_blank" rel="noopener noreferrer" />
              }
            >
              <ExternalLinkIcon />
              View offer
            </ContextMenuItem>
          ) : (
            <ContextMenuItem disabled>
              <ExternalLinkIcon />
              No link to the offer
            </ContextMenuItem>
          )}
        </ContextMenuContent>
      </ContextMenu>
      {/* Dialogs stay outside the context-menu trigger: a right-click in them must not open the menu. */}
      <OfferDetails
        offer={offer}
        events={events}
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
      />
      <ReasonDialog
        key={asking?.to ?? "closed"}
        offer={offer}
        action={asking}
        pending={pending}
        onCancel={() => setAsking(null)}
        onConfirm={(reason) => asking && run(asking, reason)}
      />
    </>
  )
}
