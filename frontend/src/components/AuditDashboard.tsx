import { useCallback, useMemo, useState } from "react"
import {
  CircleAlert,
  Download,
  Lightbulb,
  LoaderCircle,
  Search,
} from "lucide-react"
import { downloadAuditPdf } from "../api/audits"
import AppHeader from "./AppHeader"
import Breadcrumbs from "./Breadcrumbs"
import QuoteContextPanel from "./QuoteContextPanel"
import type { AuditResult, RiskFilter, RiskItem, RiskLevel } from "../types/audit"

interface AuditDashboardProps {
  result: AuditResult
  onBack: () => void
}

const LEVEL_META: Record<
  RiskLevel,
  {
    label: string
    bar: string
    badge: string
    dot: string
  }
> = {
  red: {
    label: "Критические",
    bar: "bg-red-500",
    badge: "bg-(--danger-bg) text-(--danger-ink)",
    dot: "bg-red-500 text-white",
  },
  yellow: {
    label: "Предупреждения",
    bar: "bg-amber-400",
    badge: "bg-(--warn-bg) text-(--warn-ink)",
    dot: "bg-amber-400 text-white",
  },
  green: {
    label: "Безопасно",
    bar: "bg-emerald-500",
    badge: "bg-(--ok-bg) text-(--ok-ink)",
    dot: "bg-emerald-500 text-white",
  },
}

const FILTERS: { key: RiskFilter; label: string; hint: string }[] = [
  { key: "all", label: "Все пункты", hint: "весь список" },
  { key: "red", label: "Критические", hint: "исправить до подписания" },
  { key: "yellow", label: "Предупреждения", hint: "стоит обсудить" },
  { key: "green", label: "Безопасно", hint: "замечаний нет" },
]

const formatPrice = (price: number) => `${new Intl.NumberFormat("ru-RU").format(price)} ₽`

// Статусы приходят с сервера по-английски, показываем их по-русски.
const STATUS_LABELS: Record<string, string> = {
  created: "Создана",
  processing: "В обработке",
  completed: "Завершена",
  failed: "Ошибка",
}
const formatStatus = (status: string) => STATUS_LABELS[status] ?? status

// Имя файла отчёта: номер закупки, имя загруженного документа или id.
const reportFileName = (result: AuditResult) => {
  const base = result.tenderNumber || result.title?.replace(/\.(docx|pdf)$/i, "") || result.id || "tenderscope"
  const safe = base.replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 60)
  return `Отчет_${safe || "tenderscope"}.pdf`
}

function RiskCard({ risk, onOpen }: { risk: RiskItem; onOpen: (risk: RiskItem) => void }) {
  const meta = LEVEL_META[risk.level]
  const place = [
    risk.pageNumber > 0 ? `стр. ${risk.pageNumber}` : null,
    risk.clauseNumber ? `п. ${risk.clauseNumber}` : null,
  ]
    .filter(Boolean)
    .join(", ")

  return (
    <article
      role="button"
      tabIndex={0}
      onClick={() => onOpen(risk)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          onOpen(risk)
        }
      }}
      aria-label={`Показать в контракте: ${risk.title}`}
      className="group flex cursor-pointer overflow-hidden rounded-md border border-(--line) bg-(--surface) outline-none transition hover:border-(--line-strong) focus-visible:ring-2 focus-visible:ring-(--accent-ring)"
    >
      <div className={`w-1.5 shrink-0 ${meta.bar}`} />
      <div className="min-w-0 flex-1 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-md px-2.5 py-0.5 text-xs font-semibold ${meta.badge}`}>
            {meta.label}
          </span>
          <span className="rounded-md bg-(--muted) px-2.5 py-0.5 text-xs font-medium text-(--ink-3)">
            {risk.category}
          </span>
          {place && <span className="text-xs text-(--ink-5)">{place}</span>}
        </div>
        <div className="max-w-prose">
          <h3 className="mt-3 text-base font-semibold text-pretty text-(--ink)">{risk.title}</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-pretty text-(--ink-3)">{risk.description}</p>
          <p className="mt-3 flex items-start gap-2 text-sm leading-relaxed text-pretty text-(--ink-2)">
            <Lightbulb className="mt-0.5 size-4 shrink-0 text-(--accent-ink)" />
            <span>
              <span className="font-semibold">Что сделать: </span>
              {risk.recommendation}
            </span>
          </p>
          <blockquote className="mt-4 rounded-md border border-(--line-soft) bg-(--muted-soft) p-3.5">
            <p className="line-clamp-3 text-sm leading-relaxed text-(--ink-3) italic" title={risk.quote}>
              «{risk.quote}»
            </p>
          </blockquote>
        </div>
        <span className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-(--accent-line-soft) bg-(--accent-soft) px-3 py-2.5 text-sm font-semibold text-(--accent-ink) transition group-hover:border-(--accent) group-hover:bg-(--accent) group-hover:text-white sm:w-auto sm:justify-start">
          <Search className="size-4" />
          Показать в контракте
        </span>
      </div>
    </article>
  )
}

export default function AuditDashboard({ result, onBack }: AuditDashboardProps) {
  const [filter, setFilter] = useState<RiskFilter>("all")
  const [activeRisk, setActiveRisk] = useState<RiskItem | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [pdfError, setPdfError] = useState<string | null>(null)

  const counts = useMemo(
    () => ({
      red: result.risks.filter((r) => r.level === "red").length,
      yellow: result.risks.filter((r) => r.level === "yellow").length,
      green: result.risks.filter((r) => r.level === "green").length,
    }),
    [result],
  )

  // Вердикт: спокойная строка «бейдж уровня → вывод», без рамок и цветных лент.
  const verdict =
    counts.red > 0
      ? { label: "Высокий риск", note: "контракт требует доработки", level: "red" as const }
      : counts.yellow > 0
        ? { label: "Средний риск", note: "есть вопросы к отдельным пунктам", level: "yellow" as const }
        : { label: "Низкий риск", note: "опасных пунктов не найдено", level: "green" as const }

  // Порядок severity: критические -> предупреждения -> безопасно.
  const LEVEL_ORDER: Record<RiskLevel, number> = { red: 0, yellow: 1, green: 2 }

  const visibleRisks = (filter === "all" ? result.risks : result.risks.filter((r) => r.level === filter))
    .slice()
    .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])

  // Нет данных — показываем прочерк, а не пустое место.
  const orDash = (value: string) => (value && value.trim() ? value : "—")
  const facts: { label: string; value: string; mono?: boolean }[] = [
    { label: "Номер закупки", value: orDash(result.tenderNumber), mono: true },
    { label: "Заказчик", value: orDash(result.customer) },
    { label: "Начальная цена", value: result.price > 0 ? formatPrice(result.price) : "—" },
    { label: "Закон", value: orDash(result.lawType) },
    { label: "Статус", value: orDash(formatStatus(result.status)) },
  ]

  const handleDownloadPdf = useCallback(async () => {
    if (downloading) return
    setDownloading(true)
    setPdfError(null)
    try {
      await downloadAuditPdf(result.id ?? "", reportFileName(result))
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : "Не удалось скачать отчёт. Попробуйте ещё раз.")
    } finally {
      setDownloading(false)
    }
  }, [downloading, result])

  return (
    <div className="min-h-screen">
      <AppHeader>
        <button
          type="button"
          onClick={() => void handleDownloadPdf()}
          aria-label={downloading ? "Готовим отчёт" : "Скачать PDF-отчёт"}
          className="inline-flex items-center gap-1.5 rounded-md bg-(--accent) px-2.5 py-2 text-sm font-semibold text-white transition hover:bg-(--accent-hover) active:scale-[.98] sm:gap-2 sm:px-4 sm:py-2"
        >
          {downloading ? (
            <>
              <LoaderCircle className="size-4 animate-spin" />
              <span className="hidden sm:inline">Готовим отчёт…</span>
            </>
          ) : (
            <>
              <Download className="size-4" />
              <span className="hidden md:inline">Скачать PDF-отчёт</span>
              <span className="hidden sm:inline md:hidden">Скачать PDF</span>
              <span className="sm:hidden">Отчёт</span>
            </>
          )}
        </button>
      </AppHeader>

      <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {pdfError && (
          <div
            role="alert"
            className="mb-6 flex items-start gap-2.5 rounded-md border border-(--danger-line) bg-(--danger-bg) px-4 py-3 text-sm text-(--danger-ink)"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            <span className="flex-1">{pdfError}</span>
            <button
              type="button"
              onClick={() => setPdfError(null)}
              className="text-xs font-semibold text-(--danger-icon) hover:text-(--danger-ink)"
            >
              Скрыть
            </button>
          </div>
        )}

        <Breadcrumbs
          items={[{ label: "Главная", onClick: onBack }, { label: "Проверка контракта" }]}
        />

        <h1 className="mt-2 text-xl font-bold tracking-tight text-pretty text-(--ink) sm:text-2xl">
          {orDash(result.title)}
        </h1>

        <section className="mt-4 rounded-md border border-(--line) bg-(--surface) p-4 sm:p-5">
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span
              className={`rounded-md px-2 py-0.5 text-xs font-semibold tracking-wide uppercase ${LEVEL_META[verdict.level].badge}`}
            >
              {verdict.label}
            </span>
            <span className="text-base font-semibold text-(--ink)">{verdict.note}</span>
          </p>
          {result.summary.verdict && (
            <p className="mt-2 max-w-prose text-sm leading-relaxed text-pretty text-(--ink-3)">
              {result.summary.verdict}
            </p>
          )}
        </section>

        <dl className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-px overflow-hidden rounded-md border border-(--line) bg-(--line)">
          {facts.map(({ label, value, mono }) => (
            <div key={label} className="bg-(--surface) px-4 py-3">
              <dt className="text-xs text-(--ink-4)">{label}</dt>
              <dd
                className={`mt-1 text-sm font-semibold break-words text-(--ink) ${
                  mono ? "font-mono tracking-tight" : ""
                }`}
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>

        <div className="mt-6">
          <h2 className="text-sm font-semibold text-(--ink)">Пункты контракта</h2>
          <p className="mt-1 text-xs text-(--ink-4)">Нажмите уровень, чтобы оставить только его.</p>
          <div className="mt-3 grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:grid-cols-4">
            {FILTERS.map(({ key, label, hint }) => {
              const active = filter === key
              const count = key === "all" ? result.risks.length : counts[key]
              const dot = key === "all" ? "bg-(--accent)" : LEVEL_META[key].bar
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  aria-pressed={active}
                  className={`rounded-md border px-3 py-2.5 text-left transition ${
                    active
                      ? "border-(--accent) bg-(--accent-soft)"
                      : "border-(--line) bg-(--surface) hover:border-(--line-strong)"
                  }`}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="flex min-w-0 items-start gap-1.5">
                      <span className={`mt-1.5 size-2 shrink-0 rounded-full ${dot}`} />
                      <span className="min-w-0 text-sm font-semibold leading-tight break-words text-(--ink)">{label}</span>
                    </span>
                    <span className="text-sm font-semibold text-(--ink) tabular-nums">{count}</span>
                  </span>
                  <span className="mt-1 block text-xs leading-snug text-(--ink-4)">{hint}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="mt-5 space-y-4">
          {visibleRisks.length > 0 ? (
            visibleRisks.map((risk) => (
              <RiskCard key={risk.id} risk={risk} onOpen={setActiveRisk} />
            ))
          ) : (
            <div className="rounded-md border border-dashed border-(--line-strong) p-10 text-center text-sm text-(--ink-4)">
              Нет пунктов с таким уровнем риска.
            </div>
          )}
        </div>
      </main>

      <QuoteContextPanel
        auditId={result.id}
        risk={activeRisk}
        onClose={() => setActiveRisk(null)}
      />
    </div>
  )
}
