"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { DownloadIcon, FileTextIcon, Trash2Icon, UploadIcon } from "lucide-react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { Button, buttonVariants } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { OfferDocument } from "@/lib/constants.ts"
import { formatDate } from "@/lib/format.ts"
import { translateError } from "@/lib/i18n/errors.ts"

const ACCEPT = ".pdf,.odt,.docx"

/** The offer's cover letter: details, download, upload or replace, and removal after a confirmation. */
export function CoverLetter({ offerId, letter }: { offerId: number; letter: OfferDocument | null }) {
  const { t, i18n } = useTranslation(["offers", "errors", "common"])
  const router = useRouter()
  const input = React.useRef<HTMLInputElement>(null)
  const [busy, setBusy] = React.useState(false)
  const [confirming, setConfirming] = React.useState(false)
  const url = `/api/offers/${offerId}/cover-letter`

  async function call(init: RequestInit, target = url) {
    setBusy(true)
    try {
      const response = await fetch(target, init)
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({ error: t("common:unexpectedError") }))) as {
          error: string
          code?: string
        }
        toast.error(translateError(t, failure))
        return false
      }
      router.refresh()
      return true
    } catch {
      toast.error(t("common:unexpectedError"))
      return false
    } finally {
      setBusy(false)
    }
  }

  async function onPick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    if (await call({ method: "PUT", body: file }, `${url}?filename=${encodeURIComponent(file.name)}`)) {
      toast.success(t("offers:letter.uploaded"))
    }
  }

  async function onRemove() {
    if (await call({ method: "DELETE" })) {
      setConfirming(false)
      toast.success(t("offers:letter.removed"))
    }
  }

  const size = letter
    ? letter.size >= 1024 * 1024
      ? t("offers:letter.sizeMb", { n: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(letter.size / 1024 / 1024) })
      : t("offers:letter.sizeKb", { n: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 0 }).format(Math.max(1, letter.size / 1024)) })
    : null

  return (
    <div className="grid gap-1.5">
      <h3 className="font-medium">{t("offers:letter.title")}</h3>
      {letter ? (
        <p className="flex items-center gap-1.5">
          <FileTextIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 break-all font-medium">{letter.filename}</span>
          <span className="shrink-0 text-muted-foreground">
            · {size} · {t("offers:letter.uploadedOn", { date: formatDate(letter.uploaded_at, i18n.language) })}
          </span>
        </p>
      ) : (
        <p className="text-muted-foreground">{t("offers:letter.none")}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input ref={input} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} onChange={onPick} />
        {letter && (
          <a href={url} download className={buttonVariants({ variant: "outline", size: "sm" })}>
            <DownloadIcon />
            {t("offers:letter.download")}
          </a>
        )}
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          <UploadIcon />
          {busy ? t("offers:letter.uploading") : letter ? t("offers:letter.replace") : t("offers:letter.upload")}
        </Button>
        {letter && (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setConfirming(true)}>
            <Trash2Icon />
            {t("offers:letter.remove")}
          </Button>
        )}
        <span className="text-muted-foreground">{t("offers:letter.hint")}</span>
      </div>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("offers:letter.removeTitle")}</DialogTitle>
            <DialogDescription>{t("offers:letter.removeDescription", { filename: letter?.filename ?? "" })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
              {t("offers:letter.cancel")}
            </Button>
            <Button type="button" variant="destructive" disabled={busy} onClick={onRemove}>
              {t("offers:letter.remove")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
