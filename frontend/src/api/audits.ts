import type {AuditResult, AuditSummary, RiskItem, RiskLevel} from "../types/audit"

export type LawType = "44-ФЗ" | "223-ФЗ"

export interface PageContent {
  page: number
  text: string
}

const rawBaseUrl = import.meta.env.VITE_API_URL
export const API_BASE_URL =
    rawBaseUrl !== undefined ? rawBaseUrl.trim() : import.meta.env.DEV ? "http://localhost:8080" : ""
const JSON_HEADERS = { "Content-Type": "application/json" }

const DEFAULT_TIMEOUT_MS = 15000
const START_AUDIT_TIMEOUT_MS = 60000
const UPLOAD_TIMEOUT_MS = 120000
const PDF_TIMEOUT_MS = 60000

async function parseError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string }
    if (data?.error) return data.error
  } catch {}
  return `Сервер вернул ошибку (${res.status}). Попробуйте ещё раз.`
}

// Сетевые сбои и таймауты помечаем признаком transport: экраны показывают их
// красным блоком ошибки, а не жёлтым предупреждением про недоступный ЕИС.
type TransportError = Error & { transport?: boolean }

function transportError(message: string): TransportError {
  return Object.assign(new Error(message), { transport: true })
}

export function isTransportError(err: unknown): boolean {
  return err instanceof Error && (err as TransportError).transport === true
}

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  let res: Response
  try {
    res = await fetch(`${API_BASE_URL}${path}`, { ...init, signal: controller.signal })
  } catch {
    window.clearTimeout(timer)
    throw transportError(
      controller.signal.aborted
        ? "Сервер не ответил за отведённое время. Попробуйте ещё раз."
        : "Не удалось связаться с сервером. Проверьте подключение к сети.",
    )
  }
  try {
    if (!res.ok) throw new Error(await parseError(res))
    return (await res.json()) as T
  } catch (err) {
    if (controller.signal.aborted) throw transportError("Сервер не ответил за отведённое время. Попробуйте ещё раз.")
    throw err
  } finally {
    window.clearTimeout(timer)
  }
}

export function uploadContract(file: File): Promise<{ path: string; filename: string }> {
  const form = new FormData()
  form.append("file", file)
  return request<{ path: string; filename: string }>("/api/upload", { method: "POST", body: form }, UPLOAD_TIMEOUT_MS)
}

export function startAuditByNumber(tenderNumber: string): Promise<{ id: string }> {
  return request<{ id: string }>(
    "/api/audits",
    {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ tenderNumber }),
    },
    START_AUDIT_TIMEOUT_MS,
  )
}

export function startAuditByFile(filePath: string, lawType: LawType, filename: string): Promise<{ id: string }> {
  return request<{ id: string }>(
    "/api/audits",
    {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ filePath, lawType, filename }),
    },
    START_AUDIT_TIMEOUT_MS,
  )
}

export function getAudit(id: string): Promise<AuditResult> {
  return request<AuditResult>(`/api/audits/${encodeURIComponent(id)}`)
}

const RISK_LEVELS: readonly string[] = ["red", "yellow", "green"]

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value)
    if (!Number.isNaN(parsed)) return parsed
  }
  return undefined
}

// Защита от расхождений схемы ответа: приводит произвольный объект к RiskItem.
function normalizeRisk(raw: unknown, index: number): RiskItem {
  const r = (raw ?? {}) as Record<string, unknown>
  const level = asString(r.level)
  return {
    id: asString(r.id) ?? `r-${index}`,
    category: asString(r.category) ?? "",
    level: level && RISK_LEVELS.includes(level) ? (level as RiskLevel) : "yellow",
    title: asString(r.title) ?? "",
    description: asString(r.description) ?? "",
    recommendation: asString(r.recommendation) ?? "",
    quote: asString(r.quote) ?? asString(r.exact_quote) ?? "",
    pageNumber: asNumber(r.pageNumber ?? r.page_number) ?? 0,
    clauseNumber: asString(r.clauseNumber) ?? asString(r.clause_number) ?? "",
  }
}

function normalizeAudit(raw: unknown): AuditResult {
  const r = (raw ?? {}) as Record<string, unknown>
  const summary = (r.summary ?? {}) as Record<string, unknown>
  const risks = (Array.isArray(r.risks) ? r.risks : []).map(normalizeRisk)
  const tally = (level: RiskLevel) => risks.filter((x) => x.level === level).length
  const auditSummary: AuditSummary = {
    redCount: asNumber(summary.redCount ?? r.redCount) ?? tally("red"),
    yellowCount: asNumber(summary.yellowCount ?? r.yellowCount) ?? tally("yellow"),
    greenCount: asNumber(summary.greenCount ?? r.greenCount) ?? tally("green"),
    verdict: asString(summary.verdict) ?? asString(r.verdict) ?? "",
  }
  const id = asString(r.id)
  return {
    ...(id ? { id } : {}),
    tenderNumber: asString(r.tenderNumber) ?? "",
    title: asString(r.title) ?? "",
    customer: asString(r.customer) ?? "",
    price: asNumber(r.price) ?? 0,
    lawType: asString(r.lawType) ?? "",
    status: asString(r.status) ?? "",
    summary: auditSummary,
    risks,
  }
}

// GET /api/audits — последние проверки. Ответ нормализуется; при пустом
// или неожиданном теле список считается пустым.
export async function listAudits(): Promise<AuditResult[]> {
  const data = await request<unknown>("/api/audits")
  const items = Array.isArray(data)
    ? data
    : ((data as { items?: unknown; audits?: unknown })?.items ??
        (data as { audits?: unknown })?.audits)
  if (!Array.isArray(items)) return []
  return items.map(normalizeAudit).filter((a) => Boolean(a.id || a.tenderNumber))
}

// GET /api/audits/{id}/pages/{page} — текст страницы для контекста цитаты.
export async function getPage(auditId: string, page: number): Promise<PageContent> {
  const raw = await request<unknown>(
    `/api/audits/${encodeURIComponent(auditId)}/pages/${page}`,
    {},
    DEFAULT_TIMEOUT_MS,
  )
  const text = extractPageText(raw)
  if (!text || !text.trim()) throw new Error("Не удалось получить текст страницы.")
  const number = extractPageNumber(raw) ?? page
  return { page: number, text: text.trim() }
}

function extractPageText(raw: unknown): string | undefined {
  if (typeof raw === "string") return raw
  const r = (raw ?? {}) as Record<string, unknown>
  const direct = asString(r.text) ?? asString(r.content) ?? asString(r.page_text) ?? asString(r.pageText)
  if (direct) return direct
  const blocks = r.blocks ?? r.lines
  if (Array.isArray(blocks)) return blocks.filter((b): b is string => typeof b === "string").join("\n")
  return undefined
}

function extractPageNumber(raw: unknown): number | undefined {
  if (typeof raw !== "object" || raw === null) return undefined
  const r = raw as Record<string, unknown>
  return asNumber(r.page ?? r.pageNumber ?? r.page_number)
}

// Скачивает PDF-отчёт как файл. Бросает понятную ошибку, если отчёт недоступен.
export async function downloadAuditPdf(auditId: string, fileName: string): Promise<void> {
  if (!auditId) throw new Error("Отчёт в PDF доступен только для проверок, выполненных на сервере.")
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), PDF_TIMEOUT_MS)
  let res: Response
  try {
    res = await fetch(`${API_BASE_URL}/api/audits/${encodeURIComponent(auditId)}/pdf`, {
      signal: controller.signal,
    })
  } catch {
    throw transportError(
      controller.signal.aborted
        ? "Сервер не ответил за отведённое время. Попробуйте ещё раз."
        : "Не удалось связаться с сервером. Проверьте подключение к сети.",
    )
  } finally {
    window.clearTimeout(timer)
  }
  if (!res.ok) {
    if (res.status === 404) throw new Error("Отчёт в PDF ещё не готов. Попробуйте повторить через минуту.")
    throw new Error(await parseError(res))
  }
  const blob = await res.blob()
  const href = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = href
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(href), 1000)
}
