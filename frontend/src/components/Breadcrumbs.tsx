import { Fragment } from "react"
import { ChevronRight } from "lucide-react"

export interface Crumb {
  label: string
  onClick?: () => void
}

// Хлебные крошки: «Главная › …» вместо кнопки «Назад».
// Последний уровень — текущая страница (не кликабельна), остальные — ссылки-кнопки.
export default function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Навигация" className="flex min-w-0 items-center gap-1 text-xs text-(--ink-5)">
      {items.map((crumb, i) => (
        <Fragment key={`${crumb.label}-${i}`}>
          {i > 0 && <ChevronRight aria-hidden className="size-3.5 shrink-0 text-(--ink-5)" />}
          {crumb.onClick && i < items.length - 1 ? (
            <button
              type="button"
              onClick={crumb.onClick}
              className="shrink-0 rounded px-1 py-0.5 -mx-1 font-medium transition hover:bg-(--muted) hover:text-(--ink)"
            >
              {crumb.label}
            </button>
          ) : (
            <span title={crumb.label} className="min-w-0 truncate px-1 font-medium text-(--ink-3)">
              {crumb.label}
            </span>
          )}
        </Fragment>
      ))}
    </nav>
  )
}
