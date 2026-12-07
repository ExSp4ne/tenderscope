import {useEffect, useRef, useState} from "react"
import {AlertTriangle, ArrowLeft, Check, LoaderCircle} from "lucide-react"
import {getAudit} from "../api/audits"
import AppHeader from "./AppHeader"
import type {AuditResult} from "../types/audit"

const POLL_INTERVAL_MS = 2000
const POLL_DEADLINE_MS = 5 * 60 * 1000
const PENDING_STATUSES = ["created", "processing"]

interface ProcessingScreenProps {
  auditId: string
  onComplete: (result: AuditResult) => void
  onBack: () => void
}

const STEPS = [
  { title: "Готовим документ", hint: "Загружаем закупку из ЕИС или принимаем ваш файл" },
  { title: "Разбираем пункты", hint: "Ищем опасные условия по 44-ФЗ и 223-ФЗ" },
]

export default function ProcessingScreen({ auditId, onComplete, onBack }: ProcessingScreenProps) {
  const [status, setStatus] = useState("created")
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  const onCompleteRef = useRef(onComplete)

  useEffect(() => {
    onCompleteRef.current = onComplete
  }, [onComplete])

  useEffect(() => {
    let cancelled = false
    let timer: number | null = null
    const deadline = Date.now() + POLL_DEADLINE_MS

    const poll = async () => {
      try {
        const audit = await getAudit(auditId)
        if (cancelled) return
        if (audit.status === "failed") {
          setError("К сожалению, сервер не смог обработать документ. Попробуйте ещё раз.")
          return
        }
        if (PENDING_STATUSES.includes(audit.status)) {
          if (Date.now() >= deadline) {
            setError("Проверка продолжается слишком долго. Попробуйте повторить позже.")
            return
          }
          setStatus(audit.status)
          timer = window.setTimeout(poll, POLL_INTERVAL_MS)
          return
        }
        if (audit.status === "completed") {
          onCompleteRef.current(audit)
          return
        }
        setError(`Не удалось определить состояние проверки (${audit.status}).`)
      } catch (e) {
        if (cancelled) return
        setError(e instanceof Error ? e.message : "Не удалось получить состояние проверки. Попробуйте ещё раз.")
      }
    }

    void poll()
    return () => {
      cancelled = true
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [auditId, attempt])

  const retry = () => {
    setError(null)
    setStatus("created")
    setAttempt((a) => a + 1)
  }

  const activeStep = status === "created" ? 0 : 1

  return (
    <>
      <AppHeader />
      <div className="mx-auto flex min-h-[calc(100dvh-3.5rem)] w-full max-w-md flex-col items-center justify-center px-4 py-8 sm:py-12">
      <div className="w-full rounded-md border border-(--line) bg-(--surface) p-8">
        {error ? (
          <div className="flex flex-col items-center text-center">
            <span className="flex size-14 items-center justify-center rounded-md bg-(--danger-mark) text-(--danger-icon)">
              <AlertTriangle className="size-7" />
            </span>
            <h2 className="mt-5 text-lg font-bold text-(--ink)">Не удалось завершить проверку</h2>
            <p className="mt-2 text-sm text-(--ink-4)">{error}</p>
            <div className="mt-6 flex w-full gap-3">
              <button
                type="button"
                onClick={onBack}
                className="flex-1 rounded-md border border-(--line-strong) bg-(--surface) px-4 py-3 text-sm font-semibold text-(--ink-2) transition hover:bg-(--muted-soft) active:scale-[.98]"
              >
                Назад
              </button>
              <button
                type="button"
                onClick={retry}
                className="flex-1 rounded-md bg-(--accent) px-4 py-3 text-sm font-semibold text-white transition hover:bg-(--accent-hover) active:scale-[.98]"
              >
                <span className="sm:hidden">Повторить</span>
                <span className="hidden sm:inline">Повторить проверку</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center text-center">
            <span className="flex size-14 items-center justify-center rounded-md bg-(--muted) text-(--ink-3)">
              <LoaderCircle className="size-7 animate-spin" />
            </span>
            <h2 className="mt-5 text-lg font-bold text-(--ink)">Проверяем документ</h2>
            <p className="mt-1 text-sm text-(--ink-5)">Обычно это занимает 1–2 минуты</p>

            <ul className="mt-7 w-full space-y-3 text-left">
              {STEPS.map((step, i) => {
                const done = i < activeStep
                const active = i === activeStep
                return (
                  <li
                    key={step.title}
                    className={`flex items-start gap-3 rounded-md border px-4 py-3.5 transition ${
                      active
                        ? "border-(--accent-line-soft) bg-(--accent-soft)"
                        : done
                          ? "border-(--ok-line) bg-(--ok-bg)"
                          : "border-(--line) bg-(--muted-soft)"
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md ${
                        done
                          ? "bg-emerald-500 text-white"
                          : active
                            ? "bg-(--accent) text-white"
                            : "bg-(--line) text-(--ink-5)"
                      }`}
                    >
                      {done ? (
                        <Check className="size-3.5" />
                      ) : active ? (
                        <LoaderCircle className="size-3.5 animate-spin" />
                      ) : (
                        <span className="text-xs font-bold">{i + 1}</span>
                      )}
                    </span>
                    <span>
                      <span
                        className={`block text-sm font-semibold ${
                          done
                            ? "text-(--ok-ink)"
                            : active
                              ? "text-(--ink)"
                              : "text-(--ink-5)"
                        }`}
                      >
                        {step.title}
                      </span>
                      <span className="mt-0.5 block text-xs text-(--ink-5)">{step.hint}</span>
                    </span>
                  </li>
                )
              })}
            </ul>

            <button
              type="button"
              onClick={onBack}
              className="mt-7 inline-flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium text-(--ink-4) transition hover:bg-(--muted) hover:text-(--ink-2)"
            >
              <ArrowLeft className="size-4" />
              Выйти — проверка сохранится в истории
            </button>
          </div>
        )}
      </div>
      </div>
    </>
  )
}
