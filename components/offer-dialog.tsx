"use client"

import * as React from "react"
import { toast } from "sonner"
import { useTranslation } from "react-i18next"

import { saveOfferAction } from "@/app/actions"
import { CoverLetter } from "@/components/cover-letter"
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
import { translateError } from "@/lib/i18n/errors.ts"
import {
  LANGUAGES,
  STATUS_CODES,
  WORK_MODES,
  isSent,
  type Offer,
  type OfferDocument,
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

export function OfferDialog({
  offer,
  events = [],
  letter = null,
  trigger,
}: {
  offer?: Offer
  events?: OfferEvent[]
  letter?: OfferDocument | null
  trigger: React.ReactElement
}) {
  const { t } = useTranslation(["offers", "statuses", "common", "errors"])
  const toItems = (list: readonly { code: string }[], key: (code: string) => string): Item[] =>
    list.map((x) => ({ value: x.code, label: t(key(x.code)) }))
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
        toast.success(
          result.done?.key === "added"
            ? t("offers:added", { employer: result.done.employer })
            : result.done?.key === "saved"
              ? t("offers:savedToast")
              : t("common:saved")
        )
        setOpen(false)
      } else {
        toast.error(translateError(t, result))
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{offer ? `#${offer.id} · ${offer.employer}` : t("offers:form.newTitle")}</DialogTitle>
          <DialogDescription>
            {offer ? offer.title || t("offers:form.editDescription") : t("offers:form.newDescription")}
          </DialogDescription>
        </DialogHeader>

        <form id={prefix} onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
          <Field label={t("offers:fields.employer")} htmlFor={`${prefix}-employer`}>
            <Input id={`${prefix}-employer`} name="employer" required defaultValue={offer?.employer} />
          </Field>
          <Field label={t("offers:fields.title")} htmlFor={`${prefix}-title`}>
            <Input id={`${prefix}-title`} name="title" defaultValue={offer?.title} />
          </Field>
          <Field label={t("offers:fields.url")} htmlFor={`${prefix}-url`} className="sm:col-span-2">
            <Input id={`${prefix}-url`} name="url" type="url" defaultValue={offer?.url ?? ""} />
          </Field>
          <ChoiceField
            idPrefix={prefix}
            name="status"
            label={t("offers:fields.status")}
            items={toItems(STATUS_CODES.map((code) => ({ code })), (c) => `statuses:${c}.label`)}
            defaultValue={offer?.status ?? "new"}
            allowNone={false}
            onChange={setStatus}
          />
          <Field label={t("offers:fields.blocker")} htmlFor={`${prefix}-blocker`}>
            <Input
              id={`${prefix}-blocker`}
              name="blocker"
              placeholder={t("offers:form.blockerPlaceholder")}
              defaultValue={offer?.blocker ?? ""}
            />
          </Field>
          <Field label={t("offers:fields.source")} htmlFor={`${prefix}-source`}>
            <Input
              id={`${prefix}-source`}
              name="source"
              placeholder={t("offers:form.sourcePlaceholder")}
              defaultValue={offer?.source ?? ""}
            />
          </Field>
          <ChoiceField
            idPrefix={prefix}
            name="work_mode"
            label={t("offers:fields.work_mode")}
            items={toItems(WORK_MODES, (c) => `offers:workModes.${c}`)}
            defaultValue={offer?.work_mode ?? null}
          />
          <Field label={t("offers:fields.location")} htmlFor={`${prefix}-location`}>
            <Input id={`${prefix}-location`} name="location" defaultValue={offer?.location ?? ""} />
          </Field>
          <Field label={t("offers:fields.job_type")} htmlFor={`${prefix}-job_type`}>
            <Input
              id={`${prefix}-job_type`}
              name="job_type"
              placeholder={t("offers:form.jobTypePlaceholder")}
              defaultValue={offer?.job_type ?? ""}
            />
          </Field>
          <ChoiceField
            idPrefix={prefix}
            name="language"
            label={t("offers:fields.language")}
            items={toItems(LANGUAGES, (c) => `offers:languages.${c}`)}
            defaultValue={offer?.language ?? null}
          />
          <Field label={t("offers:form.salaryMin")} htmlFor={`${prefix}-salary_min`}>
            <Input
              id={`${prefix}-salary_min`}
              name="salary_min"
              inputMode="numeric"
              defaultValue={offer?.salary_min ?? ""}
            />
          </Field>
          <Field label={t("offers:form.salaryMax")} htmlFor={`${prefix}-salary_max`}>
            <Input
              id={`${prefix}-salary_max`}
              name="salary_max"
              inputMode="numeric"
              defaultValue={offer?.salary_max ?? ""}
            />
          </Field>
          <Field label={t("offers:fields.seen_at")} htmlFor={`${prefix}-seen_at`}>
            <Input id={`${prefix}-seen_at`} name="seen_at" type="date" defaultValue={offer?.seen_at ?? ""} />
          </Field>
          {isSent(status) && (
            <Field label={t("offers:fields.sent_at")} htmlFor={`${prefix}-sent_at`}>
              <Input
                id={`${prefix}-sent_at`}
                name="sent_at"
                type="date"
                defaultValue={offer?.sent_at ?? ""}
              />
            </Field>
          )}
          <Field label={t("offers:fields.folder")} htmlFor={`${prefix}-folder`}>
            <Input
              id={`${prefix}-folder`}
              name="folder"
              placeholder={t("offers:form.folderPlaceholder")}
              defaultValue={offer?.folder ?? ""}
            />
          </Field>
          <Field label={t("offers:fields.notes")} htmlFor={`${prefix}-notes`} className="sm:col-span-2">
            <Textarea id={`${prefix}-notes`} name="notes" rows={3} defaultValue={offer?.notes ?? ""} />
          </Field>
          <Field label={t("offers:form.newNote")} htmlFor={`${prefix}-new_note`} className="sm:col-span-2">
            <Textarea
              id={`${prefix}-new_note`}
              name="new_note"
              rows={2}
              placeholder={t("offers:form.newNotePlaceholder")}
            />
          </Field>
        </form>

        {offer && <CoverLetter offerId={offer.id} letter={letter} />}

        <OfferHistory events={events} />

        <DialogFooter>
          <Button type="submit" form={prefix} disabled={pending}>
            {pending ? t("common:saving") : t("common:save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
