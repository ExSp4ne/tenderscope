import { useEffect, useState } from "react"
import { ChevronRight, CircleAlert, Clock, History, LoaderCircle } from "lucide-react"
import { getAudit, listAudits } from "../api/audits"
import { auditKey, loadHistory } from "../lib/historyStore"
import type { AuditResult } from "../types/audit"

interface HistoryListProps {
  onOpen: (result: AuditResult) => void
}

interface HistoryRow {
  key: string
  fetchId?: string
  title: string
  tenderNumber: string
  customer: string
  lawType: string
  price: number
  status: string
  redCount: number
  yellowCount: number
  snapshot?: AuditResult
}

const formatPrice = (price: number) => `${new Intl.NumberFormat("ru-RU").format(price)} ₽`

function toRow(audit: AuditResult, withSnapshot: boolean): HistoryRow {
  return {
    key: auditKey(audit),
    fetchId: audit.id,
    title: audit.title || "Проверка загруженного документа",
    tenderNumber: audit.tenderNumber,
    customer: audit.customer,
    lawType: audit.lawType,
    price: audit.price,
    status: audit.status,
    redCount: audit.summary?.redCount ?? 0,
    yellowCount: audit.summary?.yellowCount ?? 0,
    snapshot: withSnapshot ? audit : undefined,
  }
}

function statusMeta(status: string): { label: string; className: string } {
  if (status === "completed") return { label: "Готово", className: "bg-(--ok-mark) text-(--ok-ink)" }
  if (status === "failed") return { label: "Ошибка", className: "bg-(--danger-mark) text-(--danger-ink)" }
  return { label: "В обработке", className: "bg-(--warn-mark) text-(--warn-ink)" }
}

const PAGE_SIZE = 8

export default function HistoryList({ onOpen }: HistoryListProps) {
  const [rows, setRows] = useState<HistoryRow[]>(() => loadHistory().map((a) => toRow(a, true)))
  const [visible, setVisible] = useState(PAGE_SIZE)
  const [openingKey, setOpeningKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    listAudits()
      .then((apiAudits) => {
        if (cancelled) return
        setRows((prev) => {
          const seen = new Set(prev.map((r) => r.key))
          const extra = apiAudits
            .filter((a) => {
              const key = auditKey(a)
              return key !== "" && !seen.has(key)
            })
            .map((a) => toRow(a, false))
          return [...prev, ...extra]
        })
      })
      .catch(() => {
        // Сервер не отдаёт список — остаётся локальная история проверок.
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (rows.length === 0) return null

  const open = async (row: HistoryRow) => {
    if (openingKey) return
    setError(null)
    if (row.snapshot) {
      onOpen(row.snapshot)
      return
    }
    if (!row.fetchId) {
      setError("Этот отчёт больше недоступен. Запустите проверку заново.")
      return
    }
    setOpeningKey(row.key)
    try {
      const full = await getAudit(row.fetchId)
      onOpen(full)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось открыть отчёт.")
    } finally {
      setOpeningKey(null)
    }
  }

  return (
    <section className="mt-8 w-full">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <History className="size-4 shrink-0 text-(--ink-5)" />
          <h2 className="text-sm font-semibold text-(--ink)">Недавние проверки</h2>
        </div>
        <span className="text-xs tabular-nums text-(--ink-5)">{rows.length}</span>
      </div>

      {error && (
        <div className="mb-3 flex items-center gap-2 rounded-md border border-(--danger-line) bg-(--danger-bg) px-3.5 py-2.5 text-sm text-(--danger-ink)">
          <CircleAlert className="size-4 shrink-0" />
          {error}
        </div>
      )}

      <ul className="space-y-2.5">
        {rows.slice(0, visible).map((row) => {
          const openable = row.snapshot !== undefined || row.status === "completed"
          const meta = statusMeta(row.status)
          const loading = openingKey === row.key
          const subtitle = [
            row.tenderNumber || "Загруженный документ",
            row.customer,
            row.lawType,
          ]
            .filter(Boolean)
            .join(" · ")
          const inner = (
            <>
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm font-semibold text-(--ink)">{row.title}</span>
                  {!openable && (
                    <span className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${meta.className}`}>
                      {row.status === "completed" ? null : <Clock className="size-3" />}
                      {meta.label}
                    </span>
                  )}
                </span>
                <span className="mt-1 line-clamp-2 text-xs text-(--ink-4) sm:truncate">
                  {subtitle}
                </span>
              </span>
              <span className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                {(row.redCount > 0 || row.yellowCount > 0) && (
                  <span className="flex items-center gap-1.5 text-xs font-medium">
                    {row.redCount > 0 && (
                      <span className="flex items-center gap-1 text-(--danger-icon)">
                        <span className="size-2 rounded-full bg-red-500" />
                        {row.redCount}
                      </span>
                    )}
                    {row.yellowCount > 0 && (
                      <span className="flex items-center gap-1 text-(--warn-icon)">
                        <span className="size-2 rounded-full bg-amber-400" />
                        {row.yellowCount}
                      </span>
                    )}
                  </span>
                )}
                <span className="text-sm font-semibold whitespace-nowrap text-(--ink-2) tabular-nums">
                  {row.price > 0 ? formatPrice(row.price) : "—"}
                </span>
                {loading ? (
                  <LoaderCircle className="size-4 animate-spin text-(--accent-ink)" />
                ) : openable ? (
                  <span className="inline-flex items-center gap-0.5 text-(--accent-ink)">
                    <span className="hidden text-xs font-semibold sm:inline">Открыть</span>
                    <ChevronRight className="size-4" />
                  </span>
                ) : null}
              </span>
            </>
          )

          return (
            <li key={row.key}>
              {openable ? (
                <button
                  type="button"
                  onClick={() => void open(row)}
                  className="flex w-full flex-col gap-2.5 rounded-md border border-(--line) bg-(--surface) px-4 py-3 text-left transition hover:border-(--line-strong) hover:bg-(--muted-soft) sm:flex-row sm:items-center sm:gap-3"
                >
                  {inner}
                </button>
              ) : (
                <div className="flex w-full flex-col gap-2.5 rounded-md border border-(--line) bg-(--muted-soft) px-4 py-3 text-left opacity-80 sm:flex-row sm:items-center sm:gap-3">
                  {inner}
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {rows.length > PAGE_SIZE && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          <span className="text-xs text-(--ink-5)">
            Показано {Math.min(visible, rows.length)} из {rows.length}
          </span>
          {rows.length > visible && (
            <button
              type="button"
              onClick={() => setVisible((v) => v + PAGE_SIZE)}
              className="rounded-md px-3 py-1.5 text-sm font-medium text-(--accent-ink) transition hover:bg-(--muted)"
            >
              Показать ещё
            </button>
          )}
          {visible > PAGE_SIZE && (
            <button
              type="button"
              onClick={() => setVisible(PAGE_SIZE)}
              className="rounded-md px-3 py-1.5 text-sm font-medium text-(--ink-4) transition hover:bg-(--muted)"
            >
              Свернуть
            </button>
          )}
        </div>
      )}
    </section>
  )
}