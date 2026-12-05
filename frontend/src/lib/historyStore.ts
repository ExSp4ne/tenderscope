import type { AuditResult } from "../types/audit"

const STORAGE_KEY = "tenderscope.history.v1"
const MAX_ENTRIES = 12

export interface StoredAudit extends AuditResult {
  checkedAt: number
}

export function auditKey(audit: { id?: string; tenderNumber?: string }): string {
  return audit.id || audit.tenderNumber || ""
}

function isStoredAudit(value: unknown): value is StoredAudit {
  if (typeof value !== "object" || value === null) return false
  const v = value as Record<string, unknown>
  const hasKey =
    (typeof v.id === "string" && v.id.length > 0) ||
    (typeof v.tenderNumber === "string" && v.tenderNumber.length > 0)
  return hasKey && Array.isArray(v.risks) && typeof v.checkedAt === "number"
}

export function loadHistory(): StoredAudit[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(isStoredAudit)
      .sort((a, b) => b.checkedAt - a.checkedAt)
      .slice(0, MAX_ENTRIES)
  } catch {
    return []
  }
}

export function rememberAudit(result: AuditResult): void {
  if (!result) return
  const key = auditKey(result)
  if (!key) return
  const next = loadHistory().filter((item) => auditKey(item) !== key)
  next.unshift({ ...result, checkedAt: Date.now() })
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next.slice(0, MAX_ENTRIES)))
  } catch {
    // Переполнение/запрет хранилища не должны ломать интерфейс.
  }
}