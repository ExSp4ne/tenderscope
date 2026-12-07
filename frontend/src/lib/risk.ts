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
    mark: "bg-(--danger-mark) text-(--danger-strong)",
    callout: "border border-(--line) border-l-4 border-l-red-500 bg-(--surface)",
    dot: "bg-red-500",
  },
  yellow: {
    label: "Предупреждение",
    mark: "bg-(--warn-mark) text-(--warn-strong)",
    callout: "border border-(--line) border-l-4 border-l-amber-400 bg-(--surface)",
    dot: "bg-amber-400",
  },
  green: {
    label: "Безопасно",
    mark: "bg-(--ok-mark) text-(--ok-strong)",
    callout: "border border-(--line) border-l-4 border-l-emerald-500 bg-(--surface)",
    dot: "bg-emerald-500",
  },
}
