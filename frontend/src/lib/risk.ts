import type { RiskLevel } from "../types/audit"

export interface LevelAccent {
  label: string
  mark: string
  callout: string
  dot: string
}

// Цветовые акценты уровня риска, используемые панелью контекста цитаты.
export const LEVEL_ACCENT: Record<RiskLevel, LevelAccent> = {
  red: {
    label: "Критический риск",
    mark: "bg-red-200 text-red-950",
    callout: "border-red-200 bg-red-50",
    dot: "bg-red-500",
  },
  yellow: {
    label: "Предупреждение",
    mark: "bg-amber-200 text-amber-950",
    callout: "border-amber-200 bg-amber-50",
    dot: "bg-amber-400",
  },
  green: {
    label: "Безопасно",
    mark: "bg-emerald-200 text-emerald-950",
    callout: "border-emerald-200 bg-emerald-50",
    dot: "bg-emerald-500",
  },
}
