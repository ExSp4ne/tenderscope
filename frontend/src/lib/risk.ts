import type { RiskLevel } from "../types/audit"

export interface LevelAccent {
  label: string
  mark: string
  callout: string
  dot: string
}

// Цветовые акценты уровня риска, используемые панелью контекста цитаты.
// Вызов-блок — белая карточка с тонкой рамкой и цветной линией слева.
export const LEVEL_ACCENT: Record<RiskLevel, LevelAccent> = {
  red: {
    label: "Критический риск",
    mark: "bg-red-100 text-red-900",
    callout: "border border-slate-200 border-l-4 border-l-red-500 bg-white",
    dot: "bg-red-500",
  },
  yellow: {
    label: "Предупреждение",
    mark: "bg-amber-100 text-amber-900",
    callout: "border border-slate-200 border-l-4 border-l-amber-400 bg-white",
    dot: "bg-amber-400",
  },
  green: {
    label: "Безопасно",
    mark: "bg-emerald-100 text-emerald-900",
    callout: "border border-slate-200 border-l-4 border-l-emerald-500 bg-white",
    dot: "bg-emerald-500",
  },
}
