"use client"

import * as React from "react"
import { toast } from "sonner"

import { saveOfferAction } from "@/app/actions"
import { OfferHistory } from "@/components/offer-history"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import {
  LANGUAGES,
  STATUSES,
  WORK_MODES,
  isSent,
  type Offer,
  type OfferEvent,
} from "@/lib/constants.ts"

type Item = { value: string; label: string }

const NONE = "__none__"

function Field({
  label,
  htmlFor,
  className,
  children,
}: {
  label: string
  htmlFor?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={`grid gap-1.5 ${className ?? ""}`}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  )
}

function ChoiceField({
  name,
  label,
  items,
  defaultValue,
  allowNone = true,
  idPrefix,
  onChange,
}: {
  idPrefix: string
  name: string
  label: string
  items: Item[]
  defaultValue: string | null
  allowNone?: boolean
  onChange?: (value: string) => void
}) {
  const all = allowNone ? [{ value: NONE, label: "—" }, ...items] : items
  const [value, setValue] = React.useState<string>(defaultValue ?? (allowNone ? NONE : items[0].value))
  return (
    <Field label={label} htmlFor={`${idPrefix}-${name}`}>
      <input type="hidden" name={name} value={value === NONE ? "" : value} />
      <Select items={all} value={value} onValueChange={(v) => {
          const next = (v as string) ?? NONE
          setValue(next)
          onChange?.(next)
        }}>
        <SelectTrigger id={`${idPrefix}-${name}`} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {all.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

const toItems = (list: readonly { code: string; label: string }[]): Item[] =>
  list.map((x) => ({ value: x.code, label: x.label }))

export function OfferDialog({
  offer,
  events = [],
  trigger,
}: {
  offer?: Offer
  events?: OfferEvent[]
  trigger: React.ReactElement
}) {
  const [open, setOpen] = React.useState(false)
  const [pending, startTransition] = React.useTransition()
  const id = offer?.id ?? null
  const prefix = `offer-${id ?? "new"}`
  const [status, setStatus] = React.useState<string>(offer?.status ?? "new")

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    startTransition(async () => {
      const result = await saveOfferAction(id, form)
      if (result.ok) {
        toast.success(result.message ?? "Saved")
        setOpen(false)
      } else {
        toast.error(result.error)
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{offer ? `#${offer.id} · ${offer.employer}` : "New offer"}</DialogTitle>
          <DialogDescription>
            {offer ? offer.title || "Edit the offer" : "Add an offer to the tracker"}
          </DialogDescription>
        </DialogHeader>

        <form id={prefix} onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
          <Field label="Employer" htmlFor={`${prefix}-employer`}>
            <Input id={`${prefix}-employer`} name="employer" required defaultValue={offer?.employer} />
          </Field>
          <Field label="Title" htmlFor={`${prefix}-title`}>
            <Input id={`${prefix}-title`} name="title" defaultValue={offer?.title} />
          </Field>
          <Field label="Link to the offer" htmlFor={`${prefix}-url`} className="sm:col-span-2">
            <Input id={`${prefix}-url`} name="url" type="url" defaultValue={offer?.url ?? ""} />
          </Field>
          <ChoiceField
            idPrefix={prefix}
            name="status"
            label="Status"
            items={toItems(STATUSES)}
            defaultValue={offer?.status ?? "new"}
            allowNone={false}
            onChange={setStatus}
          />
          <Field label="Blocker" htmlFor={`${prefix}-blocker`}>
            <Input
              id={`${prefix}-blocker`}
              name="blocker"
              placeholder="Task that blocks progress (clear it when done)"
              defaultValue={offer?.blocker ?? ""}
            />
          </Field>
          <Field label="Source" htmlFor={`${prefix}-source`}>
            <Input
              id={`${prefix}-source`}
              name="source"
              placeholder="Indeed, ZipRecruiter…"
              defaultValue={offer?.source ?? ""}
            />
          </Field>
          <ChoiceField
            idPrefix={prefix}
            name="work_mode"
            label="Work mode"
            items={toItems(WORK_MODES)}
            defaultValue={offer?.work_mode ?? null}
          />
          <Field label="Location" htmlFor={`${prefix}-location`}>
            <Input id={`${prefix}-location`} name="location" defaultValue={offer?.location ?? ""} />
          </Field>
          <Field label="Job type" htmlFor={`${prefix}-job_type`}>
            <Input
              id={`${prefix}-job_type`}
              name="job_type"
              placeholder="Full time, permanent…"
              defaultValue={offer?.job_type ?? ""}
            />
          </Field>
          <ChoiceField
            idPrefix={prefix}
            name="language"
            label="Language"
            items={toItems(LANGUAGES)}
            defaultValue={offer?.language ?? null}
          />
          <Field label="Min. salary ($/year)" htmlFor={`${prefix}-salary_min`}>
            <Input
              id={`${prefix}-salary_min`}
              name="salary_min"
              inputMode="numeric"
              defaultValue={offer?.salary_min ?? ""}
            />
          </Field>
          <Field label="Max. salary ($/year)" htmlFor={`${prefix}-salary_max`}>
            <Input
              id={`${prefix}-salary_max`}
              name="salary_max"
              inputMode="numeric"
              defaultValue={offer?.salary_max ?? ""}
            />
          </Field>
          <Field label="Seen on" htmlFor={`${prefix}-seen_at`}>
            <Input id={`${prefix}-seen_at`} name="seen_at" type="date" defaultValue={offer?.seen_at ?? ""} />
          </Field>
          {isSent(status) && (
            <Field label="Sent on" htmlFor={`${prefix}-sent_at`}>
              <Input
                id={`${prefix}-sent_at`}
                name="sent_at"
                type="date"
                defaultValue={offer?.sent_at ?? ""}
              />
            </Field>
          )}
          <Field label="Folder" htmlFor={`${prefix}-folder`}>
            <Input
              id={`${prefix}-folder`}
              name="folder"
              placeholder="Folder holding the application files"
              defaultValue={offer?.folder ?? ""}
            />
          </Field>
          <Field label="Notes" htmlFor={`${prefix}-notes`} className="sm:col-span-2">
            <Textarea id={`${prefix}-notes`} name="notes" rows={3} defaultValue={offer?.notes ?? ""} />
          </Field>
          <Field label="Add to the history" htmlFor={`${prefix}-new_note`} className="sm:col-span-2">
            <Textarea
              id={`${prefix}-new_note`}
              name="new_note"
              rows={2}
              placeholder="E.g. followed up by email, interview scheduled…"
            />
          </Field>
        </form>

        <OfferHistory events={events} />

        <DialogFooter>
          <Button type="submit" form={prefix} disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
