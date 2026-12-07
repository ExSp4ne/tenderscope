import { useEffect, useRef, useState } from "react"
import { CircleAlert, LoaderCircle, PanelRightClose, Quote, ScanSearch } from "lucide-react"
import { getPage } from "../api/audits"
import { findQuoteRange } from "../lib/highlight"
import { LEVEL_ACCENT } from "../lib/risk"
import type { RiskItem } from "../types/audit"

interface QuoteContextPanelProps {
  auditId?: string
  risk: RiskItem | null
  onClose: () => void
}

type PageStatus = "loading" | "ready" | "fallback"

interface LoadedPage {
  key: string
  status: "ready" | "fallback"
  text: string
  page: number
}

function HighlightedText({
  text,
  quote,
  markClass,
}: {
  text: string
  quote: string
  markClass: string
}) {
  const range = findQuoteRange(text, quote)
  if (!range) return <>{text}</>
  const [start, end] = range
  return (
    <>
      {text.slice(0, start)}
      <mark className={`rounded px-0.5 font-semibold text-slate-900 ${markClass}`}>
        {text.slice(start, end)}
      </mark>
      {text.slice(end)}
    </>
  )
}

export default function QuoteContextPanel({ auditId, risk, onClose }: QuoteContextPanelProps) {
  const [loaded, setLoaded] = useState<LoadedPage | null>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  const open = risk !== null
  const riskKey = risk ? `${risk.id}:${risk.pageNumber}:${risk.quote}` : ""
  const canFetchPage = Boolean(risk && auditId && risk.pageNumber > 0)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!canFetchPage || !risk || !auditId) return
    let cancelled = false
    getPage(auditId, risk.pageNumber)
      .then((page) => {
        if (!cancelled)
          setLoaded({ key: riskKey, status: "ready", text: page.text, page: page.page })
      })
      .catch(() => {
        if (!cancelled)
          setLoaded({ key: riskKey, status: "fallback", text: "", page: risk.pageNumber })
      })
    return () => {
      cancelled = true
    }
  }, [canFetchPage, riskKey, auditId, risk])

  useEffect(() => {
    if (!open) return
    closeButtonRef.current?.focus()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  if (!risk) return null

  const matched = loaded && loaded.key === riskKey ? loaded : null
  const status: PageStatus = !canFetchPage ? "fallback" : matched ? matched.status : "loading"
  const text = matched?.text ?? ""
  const page = matched?.page ?? risk.pageNumber
  const accent = LEVEL_ACCENT[risk.level]

  return (
    <>
      <div
        aria-hidden
        className="ts-fade-in fixed inset-0 z-40 bg-slate-900/30"
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Контекст цитаты в документе"
        className="ts-slide-in fixed inset-y-0 right-0 z-50 flex w-full max-w-xl flex-col border-l border-slate-200 bg-white shadow-xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <ScanSearch className="size-5" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-slate-900">Контекст в документе</h2>
              <p className="truncate text-xs text-slate-500">
                {risk.pageNumber > 0 ? `Страница ${risk.pageNumber}` : "Документ"}
                {risk.clauseNumber ? ` · п. ${risk.clauseNumber}` : ""}
              </p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Закрыть панель"
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <PanelRightClose className="size-4" />
            <span className="hidden sm:inline">Закрыть</span>
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
          <div className={`rounded-xl border p-4 ${accent.callout}`}>
            <div className="flex items-center gap-2">
              <span className={`flex size-2.5 rounded-full ${accent.dot}`} />
              <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Проблемная фраза · {accent.label}
              </span>
            </div>
            <blockquote className="mt-2 flex items-start gap-2 text-sm leading-relaxed text-slate-800">
              <Quote className="mt-1 size-4 shrink-0 text-slate-400" />
              <p className="italic">
                <mark className={`rounded px-0.5 font-semibold text-slate-900 ${accent.mark}`}>
                  «{risk.quote}»
                </mark>
              </p>
            </blockquote>
            <p className="mt-3 text-sm font-semibold text-slate-900">{risk.title}</p>
          </div>

          {status === "loading" && (
            <div>
              <div className="flex items-center gap-2 text-sm text-slate-500">
                <LoaderCircle className="size-4 animate-spin" />
                Загружаем текст страницы...
              </div>
              <div className="mt-4 space-y-2.5" aria-hidden>
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <div
                    key={i}
                    className="h-3.5 animate-pulse rounded bg-slate-100"
                    style={{ width: `${92 - i * 7}%` }}
                  />
                ))}
              </div>
            </div>
          )}

          {status === "ready" && (
            <div>
              <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-400 uppercase">
                Страница {page}
              </h3>
              <p className="text-sm leading-relaxed whitespace-pre-line text-slate-700">
                <HighlightedText text={text} quote={risk.quote} markClass={accent.mark} />
              </p>
            </div>
          )}

          {status === "fallback" && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-start gap-2.5">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-slate-400" />
                <div className="text-sm leading-relaxed text-slate-600">
                  <p className="font-semibold text-slate-700">Полный текст страницы недоступен</p>
                  <p className="mt-1">
                    {risk.pageNumber > 0
                      ? `Не удалось загрузить страницу ${risk.pageNumber} из документа, поэтому показан только проблемный фрагмент контракта.`
                      : "Для этой карточки не указан номер страницы, поэтому показан только проблемный фрагмент контракта."}
                  </p>
                </div>
              </div>
              <blockquote className="mt-3 rounded-lg border border-slate-200 bg-white p-3 text-sm leading-relaxed text-slate-700">
                <mark className={`rounded px-0.5 font-semibold text-slate-900 ${accent.mark}`}>
                  «{risk.quote}»
                </mark>
              </blockquote>
            </div>
          )}
        </div>
      </aside>
    </>
  )
}