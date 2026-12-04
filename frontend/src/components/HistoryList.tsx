import { useEffect, useState } from "react"
import { CircleAlert, Clock, History, LoaderCircle } from "lucide-react"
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
  if (status === "completed") return { label: "Готово", className: "bg-emerald-100 text-emerald-700" }
  if (status === "failed") return { label: "Ошибка", className: "bg-red-100 text-red-700" }
  return { label: "В обработке", className: "bg-amber-100 text-amber-700" }
}

export default function HistoryList({ onOpen }: HistoryListProps) {
  const [rows, setRows] = useState<HistoryRow[]>(() => loadHistory().map((a) => toRow(a, true)))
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
      setError("Этот отчёт нельзя открыть напрямую — запустите проверку заново.")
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
    <section className="mt-10 w-full">
      <div className="mb-3 flex items-center gap-2 px-1">
        <History className="size-4 text-slate-400" />
        <h2 className="text-sm font-semibold text-slate-700">История проверок</h2>
        <span className="text-xs text-slate-400">· последние закупки</span>
      </div>

      {error && (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
          <CircleAlert className="size-4 shrink-0" />
          {error}
        </div>
      )}

      <ul className="space-y-2.5">
        {rows.map((row) => {
          const openable = row.snapshot !== undefined || row.status === "completed"
          const meta = statusMeta(row.status)
          const loading = openingKey === row.key
          const subtitle = [
            row.tenderNumber || "Загруженный файл",
            row.customer,
            row.lawType,
          ]
            .filter(Boolean)
            .join(" · ")
          const inner = (
            <>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-slate-900">{row.title}</span>
                  {openable ? (
                    <span className="hidden rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500 sm:inline">
                      открыть
                    </span>
                  ) : (
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${meta.className}`}>
                      {row.status === "completed" ? null : <Clock className="size-3" />}
                      {meta.label}
                    </span>
                  )}
                </span>
                <span className="mt-1 block truncate font-mono text-xs text-slate-400">
                  {subtitle}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-3">
                {(row.redCount > 0 || row.yellowCount > 0) && (
                  <span className="flex items-center gap-1.5 text-xs font-medium">
                    {row.redCount > 0 && (
                      <span className="flex items-center gap-1 text-red-600">
                        <span className="size-2 rounded-full bg-red-500" />
                        {row.redCount}
                      </span>
                    )}
                    {row.yellowCount > 0 && (
                      <span className="flex items-center gap-1 text-amber-600">
                        <span className="size-2 rounded-full bg-amber-400" />
                        {row.yellowCount}
                      </span>
                    )}
                  </span>
                )}
                <span className="w-28 text-right text-sm font-semibold text-slate-700">
                  {row.price > 0 ? formatPrice(row.price) : "—"}
                </span>
                {loading && <LoaderCircle className="size-4 animate-spin text-indigo-500" />}
              </span>
            </>
          )

          return (
            <li key={row.key}>
              {openable ? (
                <button
                  type="button"
                  onClick={() => void open(row)}
                  disabled={loading}
                  className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50/40 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {inner}
                </button>
              ) : (
                <div className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-left opacity-80">
                  {inner}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}