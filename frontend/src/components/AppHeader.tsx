import type { ReactNode } from "react"
import { ScanSearch } from "lucide-react"
import ThemeToggle from "./ThemeToggle"

interface AppHeaderProps {
  children?: ReactNode
}

// Единая шапка приложения: логотип слева, действия экрана справа.
export default function AppHeader({ children }: AppHeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-(--line) bg-(--surface)">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-1 sm:gap-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-(--accent) text-white">
            <ScanSearch className="size-4" />
          </span>
          <span className="truncate text-sm font-bold tracking-tight text-(--ink)">
            TenderScope
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {children}
          <ThemeToggle />
        </div>
      </div>
    </header>
  )
}
