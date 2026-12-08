import type { ChangeEvent, DragEvent, SubmitEvent } from "react"
import { useEffect, useRef, useState } from "react"
import {
  ArrowRight,
  CloudUpload,
  FileText,
  LoaderCircle,
  Upload,
  X,
} from "lucide-react"
import type { LawType } from "../api/audits"
import { getAudit, isTransportError, startAuditByFile, startAuditByNumber, uploadContract } from "../api/audits"
import AppHeader from "./AppHeader"
import HistoryList from "./HistoryList"
import { DEMO_AUDITS } from "../mocks/demos"
import type { AuditResult, RiskLevel } from "../types/audit"

const ALLOWED_EXTENSIONS = [".pdf", ".docx"]
const MAX_FILE_SIZE = 25 * 1024 * 1024
const LAW_TYPES: LawType[] = ["44-ФЗ", "223-ФЗ"]

// Акцент у карточек демо: тонкая цветная линия слева, уровень риска читается по цвету.
const DEMO_ACCENT: Record<RiskLevel, string> = {
  red: "border-l-red-500",
  yellow: "border-l-amber-400",
  green: "border-l-emerald-500",
}

interface StartScreenProps {
  onResult: (result: AuditResult) => void
  onAudit: (id: string) => void
}

function isAllowed(name: string) {
  return ALLOWED_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext))
}

// Подсказка под полем номера: пока человек печатает — нейтральная,
// после ухода из поля неполный номер подсвечивается как ошибка.
function numberHint(value: string, valid: boolean, touched: boolean): { text: string; tone: "muted" | "ok" | "bad" } {
  if (valid && value.length === 19) return { text: "19 цифр — номер закупки по 44-ФЗ.", tone: "ok" }
  if (valid && value.length === 11) return { text: "11 цифр — номер закупки по 223-ФЗ.", tone: "ok" }
  const tone = touched ? "bad" : "muted"
  if (value.length === 0) {
    return {
      text: touched
        ? "Введите номер: 19 цифр для 44-ФЗ или 11 цифр для 223-ФЗ."
        : "19 цифр — закупка по 44-ФЗ, 11 цифр — по 223-ФЗ.",
      tone,
    }
  }
  if (value.length < 11) {
    return { text: `Пока ${value.length} цифр. Нужно 11 (223-ФЗ) или 19 (44-ФЗ).`, tone }
  }
  return { text: `Пока ${value.length} цифр. Для 44-ФЗ допишите до 19.`, tone }
}

const HINT_TONE = {
  muted: "text-(--ink-4)",
  ok: "text-(--ok-ink)",
  bad: "text-(--danger-icon)",
} as const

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
  const hint = numberHint(tenderNumber, isValid, touched)

  const handleNumberChange = (e: ChangeEvent<HTMLInputElement>) => {
    setTenderNumber(e.target.value.replace(/\D/g, "").slice(0, 19))
    setEisUnavailable(false)
  }

  const runNumberAudit = async () => {
    if (busy) return
    // Не блокируем кнопку: подсказка под полем сама подсветит, что не так с номером.
    if (!isValid) {
      setTouched(true)
      return
    }
    setBusy("number")
    setError(null)
    setEisUnavailable(false)
    try {
      const { id } = await startAuditByNumber(tenderNumber)
      onAudit(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось запустить проверку.")
      // Сетевая проблема — не признак недоступного ЕИС: подсвечиваем её красным блоком.
      setEisUnavailable(!isTransportError(err))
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
    if (busy) return
    if (!file) {
      setError("Сначала выберите файл контракта — PDF или DOCX.")
      return
    }
    if (file.size > MAX_FILE_SIZE) {
      setError("Размер файла превышает максимально допустимые 25 МБ.")
      return
    }
    setBusy("file")
    setError(null)
    setEisUnavailable(false)
    try {
      const { path, filename } = await uploadContract(file)
      const { id } = await startAuditByFile(path, lawType, filename)
      onAudit(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось запустить проверку документа.")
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
    <div className="min-h-screen">
      <AppHeader />
      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
        <div className="grid gap-8 lg:grid-cols-2 lg:items-start lg:gap-10 xl:grid-cols-[1.05fr_0.95fr]">
          <div className="w-full min-w-0">
        <h1 className="text-3xl font-bold tracking-tight text-balance text-(--ink) sm:text-4xl">
          Светофор рисков
          <br />
          для госзакупок
        </h1>
        <p className="mt-3 max-w-lg text-base text-pretty text-(--ink-4)">
          Укажите номер закупки или загрузите контракт — покажем опасные пункты и что с ними сделать.
        </p>

        <div className="mt-8 w-full rounded-md border border-(--line) bg-(--surface) p-5 sm:p-7">
          <form onSubmit={handleSubmit}>
            <label htmlFor="tender-number" className="block text-sm font-semibold text-(--ink)">
              Номер закупки в ЕИС
            </label>
            <div className="mt-2.5 flex flex-col gap-3 sm:flex-row">
              <input
                id="tender-number"
                inputMode="numeric"
                autoComplete="off"
                enterKeyHint="go"
                aria-describedby="tender-hint"
                aria-invalid={touched && !isValid}
                placeholder="0173200001723000045"
                value={tenderNumber}
                onChange={handleNumberChange}
                onBlur={() => setTouched(true)}
                className={`min-w-0 flex-1 rounded-md border bg-(--surface) px-4 py-3 font-mono text-sm tracking-widest text-(--ink) outline-none transition placeholder:font-sans placeholder:tracking-normal placeholder:text-(--ink-5) focus:ring-2 ${
                  touched && !isValid
                    ? "border-(--danger-line-strong) focus:border-(--danger-line-strong) focus:ring-(--danger-ring)"
                    : "border-(--line-strong) focus:border-(--accent-strong) focus:ring-(--accent-ring)"
                }`}
              />
              <button
                type="submit"
                className="group inline-flex items-center justify-center gap-2 rounded-md bg-(--accent) px-5 py-3 text-sm font-semibold text-white transition hover:bg-(--accent-hover) active:scale-[.98]"
              >
                {busy === "number" ? (
                  <>
                    <LoaderCircle className="size-4 animate-spin" />
                    Запускаем проверку…
                  </>
                ) : (
                  <>
                    Проверить закупку
                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                  </>
                )}
              </button>
            </div>
            <p id="tender-hint" className={`mt-2 text-sm ${HINT_TONE[hint.tone]}`}>
              {hint.text}
            </p>
          </form>

          {eisUnavailable && error && (
            <div className="mt-1 rounded-md border border-(--warn-line) bg-(--warn-bg) p-4">
              <p className="text-sm font-semibold text-(--warn-strong)">ЕИС недоступен или закупка не найдена</p>
              <p className="mt-1 text-sm text-(--warn-ink)">{error}</p>
              <p className="mt-2 text-sm text-(--warn-ink)">
                Номер закупки{" "}
                <span className="font-mono font-semibold text-(--warn-strong)">{tenderNumber}</span>{" "}
                мы сохранили — можно загрузить контракт вручную.
              </p>
              <div className="mt-3 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={revealManualUpload}
                  className="inline-flex items-center gap-2 rounded-md bg-(--warn-solid) px-4 py-2 text-sm font-semibold text-white transition hover:bg-(--warn-solid-hover) active:scale-[.98]"
                >
                  <Upload className="size-4" />
                  Загрузить контракт файлом
                </button>
                <button
                  type="button"
                  onClick={() => void runNumberAudit()}
                  className="inline-flex items-center gap-2 rounded-md border border-(--warn-line-strong) bg-(--surface) px-4 py-2 text-sm font-semibold text-(--warn-ink) transition hover:bg-(--warn-mark)"
                >
                  Повторить по номеру
                </button>
              </div>
            </div>
          )}

          <div className="my-6 flex items-center gap-4">
            <span className="h-px flex-1 bg-(--line)" />
            <span className="text-xs font-medium tracking-wide text-(--ink-5) uppercase">или</span>
            <span className="h-px flex-1 bg-(--line)" />
          </div>

          <div className="mb-3">
            <span className="text-sm font-semibold text-(--ink)">Файл контракта</span>
            <div
              role="radiogroup"
              aria-label="Закон для загруженного документа"
              className="mt-3 grid grid-cols-2 gap-1 rounded-md bg-(--muted) p-1"
            >
              {LAW_TYPES.map((law) => (
                <button
                  key={law}
                  type="button"
                  role="radio"
                  aria-checked={lawType === law}
                  onClick={() => setLawType(law)}
                  className={`rounded-md px-3 py-2.5 text-sm font-semibold transition ${
                    lawType === law
                      ? "bg-(--surface) text-(--ink) ring-1 ring-(--line)"
                      : "text-(--ink-4) hover:text-(--ink-2)"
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
            className={`flex cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed px-6 py-10 text-center transition ${
              highlightDrop
                ? "border-(--warn-highlight) bg-(--warn-bg)"
                : dragging
                  ? "border-(--accent-strong) bg-(--accent-soft)"
                  : "border-(--line-strong) bg-(--muted-soft) hover:border-(--accent-line) hover:bg-(--accent-soft)"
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
              className={`flex size-12 items-center justify-center rounded-md transition ${
                dragging ? "bg-(--accent-soft) text-(--accent-ink)" : "bg-(--muted) text-(--ink-5)"
              }`}
            >
              <CloudUpload className="size-6" />
            </span>
            <span className="mt-3 text-sm font-semibold text-(--ink-2)">
              <span className="sm:hidden">Нажмите, чтобы выбрать файл</span>
              <span className="hidden sm:inline">Перетащите файл сюда или нажмите, чтобы выбрать</span>
            </span>
            <span className="mt-1 text-xs text-(--ink-5)">
              PDF или DOCX до 25 МБ · проверяем по {lawType}
            </span>
          </label>

          {(file !== null || rejected.length > 0) && (
            <div className="mt-3 space-y-2">
              {file !== null && (
                <div className="flex items-center justify-between rounded-md border border-(--line) bg-(--surface) px-3.5 py-2.5 text-sm text-(--ink-2)">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <FileText className="size-4 shrink-0 text-(--accent-ink)" />
                    <span className="truncate">{file.name}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setFile(null)}
                    className="rounded-md p-1 text-(--ink-5) transition hover:bg-(--muted) hover:text-(--ink-3)"
                    aria-label={`Убрать ${file.name}`}
                  >
                    <X className="size-4" />
                  </button>
                </div>
              )}
              {rejected.length > 0 && (
                <p className="text-sm text-(--danger-icon)">
                  Формат файлов не поддерживается: {rejected.join(", ")}. Прикрепите документ в формате
                  PDF или DOCX.
                </p>
              )}
            </div>
          )}

          {file !== null && (
            <button
              type="button"
              onClick={handleStartFile}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-md bg-(--accent) px-4 py-3 text-sm font-semibold text-white transition hover:bg-(--accent-hover) active:scale-[.98]"
            >
              {busy === "file" ? (
                <>
                  <LoaderCircle className="size-4 animate-spin" />
                  Загружаем документ…
                </>
              ) : (
                <>
                  Проверить документ ({lawType})
                  <ArrowRight className="size-4" />
                </>
              )}
            </button>
          )}

          {!eisUnavailable && error && (
            <div className="mt-4 rounded-md border border-(--danger-line) bg-(--danger-bg) px-4 py-3 text-sm text-(--danger-ink)">
              {error}
            </div>
          )}
        </div>
          </div>

          <div className="w-full min-w-0">
        <section className="w-full">
          <h2 className="text-sm font-semibold text-(--ink)">Посмотреть на примере</h2>
          <div className="mt-3 grid w-full gap-2">
            {DEMO_AUDITS.map((demo) => (
              <button
                key={demo.key}
                type="button"
                onClick={() => void handleDemo(demo)}
                className={`flex w-full items-center gap-3 rounded-md border border-(--line) border-l-[3px] bg-(--surface) px-4 py-3 text-left transition hover:border-(--line-strong) active:scale-[.99] ${DEMO_ACCENT[demo.accent]}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-medium tracking-wide text-(--ink-5) uppercase">
                    Пример
                  </span>
                  <span className="mt-0.5 block text-sm font-semibold text-(--ink)">{demo.tagline}</span>
                  <span className="mt-0.5 line-clamp-2 block text-xs text-(--ink-4)">{demo.result.title}</span>
                </span>
                <span className="shrink-0 text-xs font-semibold text-(--accent-ink)">Открыть</span>
              </button>
            ))}
          </div>
        </section>

        <HistoryList onOpen={onResult} />
          </div>
        </div>

        <p className="mt-14 text-center text-xs text-(--ink-5)">
          Проверка по 44-ФЗ и 223-ФЗ · поиск опасных пунктов · светофор рисков
        </p>
      </div>
    </div>
  )
}
