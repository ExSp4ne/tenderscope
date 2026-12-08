import { useState } from "react"
import { Moon, Sun } from "lucide-react"

const STORAGE_KEY = "ts-theme"

function applyTheme(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark)
  document.documentElement.style.colorScheme = dark ? "dark" : "light"
  try {
    localStorage.setItem(STORAGE_KEY, dark ? "dark" : "light")
  } catch {
    // приватный режим браузера — тема не сохранится, но применится
  }
}

// Переключатель тёмной темы. Начальное состояние выставлено inline-скриптом
// в index.html, здесь только читаем класс и реагируем на клики.
export default function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"))

  const toggle = () => {
    const next = !dark
    applyTheme(next)
    setDark(next)
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? "Светлая тема" : "Тёмная тема"}
      title={dark ? "Светлая тема" : "Тёмная тема"}
      className="flex size-8 items-center justify-center rounded-md text-(--ink-4) transition hover:bg-(--hover) hover:text-(--ink)"
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  )
}
