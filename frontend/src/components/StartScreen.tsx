import type { ChangeEvent, DragEvent, SubmitEvent } from "react"
import { useEffect, useRef, useState } from "react"
import {
  ArrowRight,
  CloudUpload,
  FileText,
  LoaderCircle,
  Scale,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from "lucide-react"
import type { LawType } from "../api/audits"
import { getAudit, startAuditByFile, startAuditByNumber, uploadContract } from "../api/audits"
import HistoryList from "./HistoryList"
import { DEMO_AUDITS } from "../mocks/demos"
import type { AuditResult, RiskLevel } from "../types/audit"

const ALLOWED_EXTENSIONS = [".pdf", ".docx"]
const LAW_TYPES: LawType[] = ["44-ФЗ", "223-ФЗ"]

const DEMO_ACCENT: Record<RiskLevel, string> = {
  red: "border-red-200 bg-red-50/70 text-red-700 hover:border-red-300 hover:bg-red-100/70",
  yellow:
    "border-amber-200 bg-amber-50/70 text-amber-700 hover:border-amber-300 hover:bg-amber-100/70",
  green:
    "border-emerald-200 bg-emerald-50/70 text-emerald-700 hover:border-emerald-300 hover:bg-emerald-100/70",
}

interface StartScreenProps {
  onResult: (result: AuditResult) => void
  onAudit: (id: string) => void
}

function isAllowed(name: string) {
  return ALLOWED_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext))
}

const FEATURES = [
  { Icon: Scale, text: "Проверка по 44-ФЗ и 223-ФЗ" },
  { Icon: ShieldCheck, text: "Поиск опасных пунктов контракта" },
  { Icon: ScanSearch, text: "Светофор рисков за секунды" },
]

export default function StartScreen({ onResult, onAudit }: StartScreenProps) {
  const [tenderNumber, setTenderNumber] = useState("")
  const [touched, setTouched] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [rejected, setRejected] = useState<string[]>([])
  const [dragging, setDragging] = useState(false)
  const [lawType, setLawType] = useState<LawType>("44-ФЗ")
  const [busy, setBusy] = useState<"number" | "file" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [eisUnavailable, setEisUnavailable] = useState(false)
  const [highlightDrop, setHighlightDrop] = useState(false)

  const dropzoneRef = useRef<HTMLLabelElement>(null)
  const highlightTimer = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current)
    }
  }, [])

  const isValid = /^\d{11}$|^\d{19}$/.test(tenderNumber)

  const handleNumberChange = (e: ChangeEvent<HTMLInputElement>) => {
    setTenderNumber(e.target.value.replace(/\D/g, "").slice(0, 19))
    setEisUnavailable(false)
  }

  const runNumberAudit = async () => {
    if (!isValid || busy) return
    setBusy("number")
    setError(null)
    setEisUnavailable(false)
    try {
      const { id } = await startAuditByNumber(tenderNumber)
      onAudit(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось запустить проверку.")
      setEisUnavailable(true)
    } finally {
      setBusy(null)
    }
  }

  const handleSubmit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault()
    setTouched(true)
    void runNumberAudit()
  }

  const revealManualUpload = () => {
    dropzoneRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })
    setHighlightDrop(true)
    if (highlightTimer.current !== null) window.clearTimeout(highlightTimer.current)
    highlightTimer.current = window.setTimeout(() => setHighlightDrop(false), 1800)
  }

  const handleStartFile = async () => {
    if (!file || busy) return
    setBusy("file")
    setError(null)
    setEisUnavailable(false)
    try {
      const { path } = await uploadContract(file)
      const { id } = await startAuditByFile(path, lawType)
      onAudit(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось запустить проверку файла.")
    } finally {
      setBusy(null)
    }
  }

  const acceptFiles = (list: FileList) => {
    const incoming = Array.from(list)
    const allowed = incoming.filter((f) => isAllowed(f.name))
    if (allowed.length > 0) setFile(allowed[allowed.length - 1])
    setRejected(incoming.filter((f) => !isAllowed(f.name)).map((f) => f.name))
  }

  const handleDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault()
    setDragging(false)
    if (e.dataTransfer.files.length > 0) acceptFiles(e.dataTransfer.files)
  }
  const handleDemo = async (demo: (typeof DEMO_AUDITS)[number]) => {
    try {
      const serverDemo = await getAudit(demo.key)
      onResult(serverDemo)
    } catch {
      onResult(demo.result)
    }
  }
  return (
    <div className="relative isolate overflow-hidden">
      {/* фоновые пятна */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-b from-indigo-50 via-white to-white"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 -right-32 -z-10 size-96 rounded-full bg-indigo-300/40 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-40 -left-32 -z-10 size-96 rounded-full bg-violet-300/40 blur-3xl"
      />

      <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-col items-center px-4 py-12">
        <div className="flex items-center gap-2.5">
          <span className="flex size-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30">
            <ScanSearch className="size-5" />
          </span>
          <span className="text-lg font-bold tracking-tight text-slate-900">TenderScope</span>
        </div>

        <h1 className="mt-12 bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-700 bg-clip-text text-center text-4xl font-extrabold tracking-tight text-transparent sm:text-5xl">
          Светофор рисков
          <br />
          для госзакупок
        </h1>
        <p className="mt-4 max-w-lg text-center text-base text-slate-500">
          Проверьте контракт на опасные пункты и получите наглядный разбор за секунды.
        </p>

        <div className="mt-10 w-full rounded-3xl border border-slate-200/80 bg-white/80 p-6 shadow-xl shadow-slate-900/5 ring-1 ring-white/60 backdrop-blur sm:p-8">
          <form onSubmit={handleSubmit}>
            <label htmlFor="tender-number" className="block text-sm font-semibold text-slate-700">
              Номер закупки в ЕИС
            </label>
            <div className="mt-2.5 flex flex-col gap-3 sm:flex-row">
              <input
                id="tender-number"
                inputMode="numeric"
                placeholder="0173200001723000045"
                value={tenderNumber}
                onChange={handleNumberChange}
                onBlur={() => setTouched(true)}
                className={`min-w-0 flex-1 rounded-xl border bg-white px-4 py-3 font-mono text-sm tracking-widest text-slate-900 shadow-sm outline-none transition placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:ring-4 ${
                  touched && !isValid
                    ? "border-red-300 focus:border-red-400 focus:ring-red-100"
                    : "border-slate-300 focus:border-indigo-400 focus:ring-indigo-100"
                }`}
              />
              <button
                type="submit"
                disabled={!isValid || busy !== null}
                className="group inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:from-indigo-700 hover:to-violet-700 hover:shadow-indigo-500/40 active:scale-[.98] disabled:cursor-not-allowed disabled:from-slate-200 disabled:to-slate-200 disabled:text-slate-400 disabled:shadow-none"
              >
                {busy === "number" ? (
                  <>
                    <LoaderCircle className="size-4 animate-spin" />
                    Запускаем...
                  </>
                ) : (
                  <>
                    Проверить контракт
                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                  </>
                )}
              </button>
            </div>
            <div className="mt-2 min-h-5 text-sm">
              {touched && !isValid && (
                <p className="text-red-600">Укажите номер закупки — 11 или 19 цифр.</p>
              )}
            </div>
          </form>

          {eisUnavailable && error && (
            <div className="mt-1 rounded-2xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-sm font-semibold text-amber-900">ЕИС недоступен или закупка не найдена</p>
              <p className="mt-1 text-sm text-amber-800">{error}</p>
              <p className="mt-2 text-sm text-amber-800">
                Номер закупки{" "}
                <span className="font-mono font-semibold text-amber-900">{tenderNumber}</span>{" "}
                сохранён. Можно загрузить контракт вручную.
              </p>
              <div className="mt-3 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={revealManualUpload}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-600 active:scale-[.98]"
                >
                  <Upload className="size-4" />
                  Загрузить файл вручную
                </button>
                <button
                  type="button"
                  onClick={() => void runNumberAudit()}
                  disabled={busy !== null}
                  className="inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-700 transition hover:bg-amber-100 disabled:opacity-60"
                >
                  Повторить по номеру
                </button>
              </div>
            </div>
          )}

          <div className="my-6 flex items-center gap-4">
            <span className="h-px flex-1 bg-slate-200" />
            <span className="text-xs font-medium tracking-wide text-slate-400 uppercase">или</span>
            <span className="h-px flex-1 bg-slate-200" />
          </div>

          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-semibold text-slate-700">
              Закон для загруженного файла
            </span>
            <div
              role="radiogroup"
              aria-label="Закон для загруженного файла"
              className="flex rounded-xl bg-slate-100 p-1"
            >
              {LAW_TYPES.map((law) => (
                <button
                  key={law}
                  type="button"
                  role="radio"
                  aria-checked={lawType === law}
                  onClick={() => setLawType(law)}
                  className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition ${
                    lawType === law
                      ? "bg-white text-indigo-700 shadow-sm"
                      : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {law}
                </button>
              ))}
            </div>
          </div>

          <label
            ref={dropzoneRef}
            htmlFor="contract-files"
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${
              highlightDrop
                ? "border-amber-400 bg-amber-50/70 ring-4 ring-amber-200"
                : dragging
                  ? "border-indigo-400 bg-indigo-50/70"
                  : "border-slate-300 bg-slate-50/60 hover:border-indigo-300 hover:bg-indigo-50/40"
            }`}
          >
            <input
              id="contract-files"
              type="file"
              accept=".pdf,.docx"
              className="hidden"
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                if (e.target.files && e.target.files.length > 0) acceptFiles(e.target.files)
                e.target.value = ""
              }}
            />
            <span
              className={`flex size-12 items-center justify-center rounded-full transition ${
                dragging ? "bg-indigo-100 text-indigo-600" : "bg-slate-100 text-slate-400"
              }`}
            >
              <CloudUpload className="size-6" />
            </span>
            <span className="mt-3 text-sm font-semibold text-slate-700">
              Перетащите контракт сюда или нажмите для выбора
            </span>
            <span className="mt-1 text-xs text-slate-400">
              PDF, DOCX — до 30 МБ. Закон: {lawType}
            </span>
          </label>

          {(file !== null || rejected.length > 0) && (
            <div className="mt-3 space-y-2">
              {file !== null && (
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-700 shadow-sm">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <FileText className="size-4 shrink-0 text-indigo-500" />
                    <span className="truncate">{file.name}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setFile(null)}
                    className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                    aria-label={`Убрать ${file.name}`}
                  >
                    <X className="size-4" />
                  </button>
                </div>
              )}
              {rejected.length > 0 && (
                <p className="text-sm text-red-600">
                  Не поддерживается: {rejected.join(", ")} — нужны файлы PDF или DOCX.
                </p>
              )}
            </div>
          )}

          {file !== null && (
            <button
              type="button"
              onClick={handleStartFile}
              disabled={busy !== null}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:from-indigo-700 hover:to-violet-700 active:scale-[.98] disabled:cursor-not-allowed disabled:from-slate-200 disabled:to-slate-200 disabled:text-slate-400 disabled:shadow-none"
            >
              {busy === "file" ? (
                <>
                  <LoaderCircle className="size-4 animate-spin" />
                  Загружаем файл...
                </>
              ) : (
                <>
                  Проверить файл ({lawType})
                  <ArrowRight className="size-4" />
                </>
              )}
            </button>
          )}

          {!eisUnavailable && error && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}
        </div>

        <div className="mt-6 w-full">
          <div className="mb-3 flex items-center justify-center gap-2 text-xs font-medium tracking-wide text-slate-400 uppercase">
            <Sparkles className="size-3.5" />
            Быстрые демо-закупки
          </div>
          <div className="grid w-full gap-3 sm:grid-cols-3">
            {DEMO_AUDITS.map((demo) => (
              <button
                key={demo.key}
                type="button"
                onClick={() => void handleDemo(demo)}
                className={`flex flex-col items-start gap-0.5 rounded-2xl border px-4 py-3 text-left transition active:scale-[.99] ${DEMO_ACCENT[demo.accent]}`}
              >
                <span className="text-sm font-bold">{demo.title}</span>
                <span className="text-xs font-medium opacity-90">{demo.tagline}</span>
              </button>
            ))}
          </div>
        </div>

        <HistoryList onOpen={onResult} />

        <ul className="mt-10 grid w-full gap-3 sm:grid-cols-3">
          {FEATURES.map(({ Icon, text }) => (
            <li
              key={text}
              className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200/70 bg-white/60 px-3 py-4 text-center text-xs font-medium text-slate-600 backdrop-blur"
            >
              <span className="flex size-9 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
                <Icon className="size-4.5" />
              </span>
              {text}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
