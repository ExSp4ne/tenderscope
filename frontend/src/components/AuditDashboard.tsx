import { useCallback, useMemo, useState } from "react"
import {
  ArrowLeft,
  Building,
  CircleAlert,
  Download,
  Flag,
  Hash,
  Lightbulb,
  LoaderCircle,
  Quote,
  Scale,
  Search,
  ShieldCheck,
  ShieldExclamationPoint,
  ShieldX,
  TriangleExclamationPoint,
  Wallet,
} from "lucide-react"
import { downloadAuditPdf } from "../api/audits"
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
    Icon: typeof ShieldX
    bar: string
    icon: string
    badge: string
    counter: string
    counterActive: string
  }
> = {
  red: {
    label: "Критические",
    Icon: ShieldX,
    bar: "bg-red-500",
    icon: "text-red-600",
    badge: "bg-red-50 text-red-700",
    counter: "border border-slate-200 bg-white text-slate-900 hover:bg-slate-50",
    counterActive: "border border-slate-900 bg-white text-slate-900 ring-1 ring-slate-900",
  },
  yellow: {
    label: "Предупреждения",
    Icon: TriangleExclamationPoint,
    bar: "bg-amber-400",
    icon: "text-amber-500",
    badge: "bg-amber-50 text-amber-700",
    counter: "border border-slate-200 bg-white text-slate-900 hover:bg-slate-50",
    counterActive: "border border-slate-900 bg-white text-slate-900 ring-1 ring-slate-900",
  },
  green: {
    label: "Безопасно",
    Icon: ShieldCheck,
    bar: "bg-emerald-500",
    icon: "text-emerald-600",
    badge: "bg-emerald-50 text-emerald-700",
    counter: "border border-slate-200 bg-white text-slate-900 hover:bg-slate-50",
    counterActive: "border border-slate-900 bg-white text-slate-900 ring-1 ring-slate-900",
  },
}

const FILTERS: { key: RiskFilter; label: string }[] = [
  { key: "all", label: "Все" },
  { key: "red", label: "Только красные" },
  { key: "yellow", label: "Жёлтые" },
  { key: "green", label: "Зелёные" },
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
      aria-label={`Показать в контексте: ${risk.title}`}
      className="group flex cursor-pointer overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm outline-none transition hover:shadow-md focus-visible:ring-2 focus-visible:ring-blue-400"
    >
      <div className={`w-1.5 shrink-0 ${meta.bar}`} />
      <div className="flex-1 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${meta.badge}`}>
            {meta.label}
          </span>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
            {risk.category}
          </span>
        </div>
        <h3 className="mt-3 text-base font-semibold text-slate-900">{risk.title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{risk.description}</p>
        <p className="mt-3 flex items-start gap-2 text-sm leading-relaxed text-slate-700">
          <Lightbulb className="mt-0.5 size-4 shrink-0 text-blue-600" />
          <span>
            <span className="font-semibold">Рекомендация: </span>
            {risk.recommendation}
          </span>
        </p>
        <blockquote className="mt-4 rounded-lg border border-slate-100 bg-slate-50 p-3.5">
          <Quote className="mb-1 inline size-3.5 text-slate-400" />
          <p className="inline text-sm leading-relaxed text-slate-600 italic">«{risk.quote}»</p>
          <footer className="mt-2 flex items-center gap-1 text-xs font-medium text-blue-700">
            стр. {risk.pageNumber}, п. {risk.clauseNumber}
            <Search className="size-3.5" />
            <span className="font-semibold underline decoration-dotted underline-offset-2">
              открыть в контексте
            </span>
          </footer>
        </blockquote>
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

  const verdict =
    counts.red > 0
      ? {
          title: "Высокий риск — контракт требует доработки",
          box: "border-l-red-500",
          icon: "text-red-600",
          Icon: ShieldExclamationPoint,
        }
      : counts.yellow > 0
        ? {
            title: "Средний риск — есть вопросы к отдельным пунктам",
            box: "border-l-amber-400",
            icon: "text-amber-500",
            Icon: TriangleExclamationPoint,
          }
        : {
            title: "Низкий риск — контракт выглядит безопасно",
            box: "border-l-emerald-500",
            icon: "text-emerald-600",
            Icon: ShieldCheck,
          }

  const visibleRisks =
    filter === "all" ? result.risks : result.risks.filter((r) => r.level === filter)

  const facts = [
    { Icon: Hash, label: "Номер закупки", value: result.tenderNumber },
    { Icon: Building, label: "Заказчик", value: result.customer },
    { Icon: Wallet, label: "Начальная цена", value: formatPrice(result.price) },
    { Icon: Scale, label: "Закон", value: result.lawType },
    { Icon: Flag, label: "Статус", value: formatStatus(result.status) },
  ]

  const handleDownloadPdf = useCallback(async () => {
    if (downloading) return
    setDownloading(true)
    setPdfError(null)
    try {
      await downloadAuditPdf(result.id ?? "", reportFileName(result))
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : "Не удалось скачать PDF-отчёт.")
    } finally {
      setDownloading(false)
    }
  }, [downloading, result])

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <ArrowLeft className="size-4" />
            Новый аудит
          </button>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm font-semibold text-slate-900 sm:inline">TenderScope</span>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={downloading}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700 active:scale-[.98] disabled:cursor-wait disabled:opacity-70"
            >
              {downloading ? (
                <>
                  <LoaderCircle className="size-4 animate-spin" />
                  <span className="hidden sm:inline">Готовим PDF...</span>
                  <span className="sm:hidden">PDF...</span>
                </>
              ) : (
                <>
                  <Download className="size-4" />
                  <span className="hidden md:inline">Скачать PDF-отчет для руководителя</span>
                  <span className="hidden sm:inline md:hidden">Скачать PDF</span>
                  <span className="sm:hidden">PDF</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8">
        {pdfError && (
          <div
            role="alert"
            className="mb-6 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            <span className="flex-1">{pdfError}</span>
            <button
              type="button"
              onClick={() => setPdfError(null)}
              className="text-xs font-semibold text-red-500 hover:text-red-700"
            >
              Скрыть
            </button>
          </div>
        )}

        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{result.title}</h1>

        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
          {facts.map(({ Icon, label, value }) => (
            <div key={label}>
              <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <Icon className="size-3.5" />
                {label}
              </dt>
              <dd className="mt-0.5 truncate text-sm font-semibold text-slate-900" title={value}>
                {value}
              </dd>
            </div>
          ))}
        </dl>

        <div className={`mt-6 flex items-start gap-3 rounded-lg border border-slate-200 border-l-4 bg-white p-4 ${verdict.box}`}>
          <verdict.Icon className={`mt-0.5 size-5 shrink-0 ${verdict.icon}`} />
          <div>
            <p className="text-sm font-semibold text-slate-900">{verdict.title}</p>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">{result.summary.verdict}</p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {(Object.keys(LEVEL_META) as RiskLevel[]).map((level) => {
            const meta = LEVEL_META[level]
            const active = filter === level
            return (
              <button
                key={level}
                type="button"
                onClick={() => setFilter(active ? "all" : level)}
                className={`flex items-center gap-3 rounded-lg p-4 text-left transition ${active ? meta.counterActive : meta.counter}`}
              >
                <meta.Icon className={`size-8 ${meta.icon}`} />
                <span>
                  <span className="block text-2xl leading-none font-bold">{counts[level]}</span>
                  <span className="mt-1 block text-xs font-medium text-slate-500">{meta.label}</span>
                </span>
              </button>
            )
          })}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          {FILTERS.map(({ key, label }) => {
            const active = filter === key
            const count = key === "all" ? result.risks.length : counts[key]
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
                  active
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {label}
                <span className={`ml-1.5 text-xs ${active ? "text-slate-400" : "text-slate-400"}`}>
                  {count}
                </span>
              </button>
            )
          })}
        </div>

        <div className="mt-5 space-y-4">
          {visibleRisks.length > 0 ? (
            visibleRisks.map((risk) => (
              <RiskCard key={risk.id} risk={risk} onOpen={setActiveRisk} />
            ))
          ) : (
            <div className="rounded-lg border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
              Нет карточек с этим уровнем риска.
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
