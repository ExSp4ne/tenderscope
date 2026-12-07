import { useEffect, useMemo, useRef, useState } from "react"
import type { ReactNode } from "react"
import { CircleAlert, LoaderCircle, Quote, ScanSearch, X } from "lucide-react"
import { getPage } from "../api/audits"
import { findQuoteRange } from "../lib/highlight"
import { formatPageText } from "../lib/pageText"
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

// Текст страницы после переформатирования: абзацы, заголовки разделов
// и подсветка опасной формулировки; при открытии прокручивает к подсветке.
function PageText({ text, quote, markClass }: { text: string; quote: string; markClass: string }) {
  const { blocks, full } = useMemo(() => {
    const parsed = formatPageText(text)
    // start — смещение блока в склеенном тексте (разделитель между блоками "\n\n").
    const withStart = parsed.map((block, i) => ({
      ...block,
      start: parsed.slice(0, i).reduce((sum, prev) => sum + prev.text.length + 2, 0),
    }))
    return { blocks: withStart, full: parsed.map((block) => block.text).join("\n\n") }
  }, [text])
  const range = useMemo(() => findQuoteRange(full, quote), [full, quote])
  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bodyRef.current?.querySelector("mark")?.scrollIntoView({ block: "center" })
  }, [range])

  return (
    <div ref={bodyRef} className="space-y-2.5">
      {blocks.map((block, i) => {
        const start = block.start
        let inner: ReactNode = block.text
        if (range) {
          const s = Math.max(0, range[0] - start)
          const e = Math.min(block.text.length, range[1] - start)
          if (s < e) {
            inner = (
              <>
                {block.text.slice(0, s)}
                <mark className={`rounded px-0.5 font-semibold text-(--ink) ${markClass}`}>
                  {block.text.slice(s, e)}
                </mark>
                {block.text.slice(e)}
              </>
            )
          }
        }
        return block.kind === "heading" ? (
          <p key={i} className="pt-2 text-sm font-bold tracking-wide text-(--ink)">
            {inner}
          </p>
        ) : (
          <p key={i} className="text-sm leading-relaxed text-pretty text-(--ink-2)">
            {inner}
          </p>
        )
      })}
    </div>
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
        className="ts-fade-in fixed inset-0 z-40 bg-neutral-900/50 backdrop-blur-sm"
        onClick={onClose}
      />
      <div
        className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose()
        }}
      >
        <aside
          role="dialog"
          aria-modal="true"
          aria-label="Контекст цитаты в документе"
          className="ts-modal-pop flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-xl border border-(--line) bg-(--surface) pb-[env(safe-area-inset-bottom)] sm:max-h-[85vh] sm:max-w-2xl sm:rounded-md sm:pb-0"
        >
        <div className="flex justify-center pt-2 sm:hidden" aria-hidden>
          <span className="h-1 w-10 rounded-full bg-(--line-strong)" />
        </div>
        <header className="flex items-center justify-between gap-3 border-b border-(--line) px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-(--muted) text-(--ink-2)">
              <ScanSearch className="size-5" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-(--ink)">Содержание в документе</h2>
              <p className="truncate text-xs text-(--ink-4)">
                {risk.pageNumber > 0 ? `Страница ${risk.pageNumber}` : "Документ"}
                {risk.clauseNumber ? ` · п. ${risk.clauseNumber}` : ""}
              </p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium text-(--ink-4) transition hover:bg-(--muted) hover:text-(--ink-1)"
          >
            <X className="size-4" />
            Закрыть
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5 sm:py-5">
          <div className={`rounded-md border p-4 ${accent.callout}`}>
            <div className="flex items-center gap-2">
              <span className={`flex size-2.5 rounded-full ${accent.dot}`} />
              <span className="text-xs font-semibold tracking-wide text-(--ink-4) uppercase">
                Опасная формулировка · {accent.label}
              </span>
            </div>
            <blockquote className="mt-2 flex items-start gap-2 text-sm leading-relaxed text-(--ink-1)">
              <Quote className="mt-1 size-4 shrink-0 text-(--ink-5)" />
              <p className="italic">
                <mark className={`rounded px-0.5 font-semibold text-(--ink) ${accent.mark}`}>
                  «{risk.quote}»
                </mark>
              </p>
            </blockquote>
            <p className="mt-3 text-sm font-semibold text-(--ink)">{risk.title}</p>
          </div>

          {status === "loading" && (
            <div>
              <div className="flex items-center gap-2 text-sm text-(--ink-4)">
                <LoaderCircle className="size-4 animate-spin" />
                Загружаем текст страницы…
              </div>
              <div className="mt-4 space-y-2.5" aria-hidden>
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <div
                    key={i}
                    className="h-3.5 animate-pulse rounded bg-(--muted)"
                    style={{ width: `${92 - i * 7}%` }}
                  />
                ))}
              </div>
            </div>
          )}

          {status === "ready" && (
            <div>
              <h3 className="mb-2 text-xs font-semibold tracking-wide text-(--ink-5) uppercase">
                Страница {page}
              </h3>
              <PageText text={text} quote={risk.quote} markClass={accent.mark} />
            </div>
          )}

          {status === "fallback" && (
            <div className="rounded-md border border-(--line) bg-(--muted-soft) p-4">
              <div className="flex items-start gap-2.5">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-(--ink-5)" />
                <div className="text-sm leading-relaxed text-(--ink-3)">
                  <p className="font-semibold text-(--ink-2)">Полный текст страницы недоступен</p>
                  <p className="mt-1">
                    {risk.pageNumber > 0
                      ? `Не удалось получить страницу ${risk.pageNumber} — показываем только фрагмент с опасной формулировкой.`
                      : "В карточке не указан номер страницы — показываем только фрагмент с опасной формулировкой."}
                  </p>
                </div>
              </div>
              <blockquote className="mt-3 rounded-md border border-(--line) bg-(--surface) p-3 text-sm leading-relaxed text-(--ink-2)">
                <mark className={`rounded px-0.5 font-semibold text-(--ink) ${accent.mark}`}>
                  «{risk.quote}»
                </mark>
              </blockquote>
            </div>
          )}
        </div>
        </aside>
      </div>
    </>
  )
}