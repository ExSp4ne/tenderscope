// Текст страницы, извлечённый из PDF, приходит с жёсткими переносами на каждой
// визуальной строке. Этот модуль собирает строки обратно в абзацы и выделяет
// заголовки, чтобы страницу можно было читать как обычный документ.

export interface PageBlock {
  kind: "text" | "heading"
  text: string
}

// Начало строки, с которого в договорах начинается отдельный пункт.
const ITEM_START = /^(\d+(?:\.\d+)*[.)](\s|$)|\d+(?:\.\d+)+\s|[а-яёa-z][).]\s|[-—–]\s)/i

// Строка из одних заглавных букв — похоже на раздел договора.
function looksLikeHeading(line: string): boolean {
  if (line.length < 3 || line.length > 90) return false
  if (!/^[0-9А-ЯЁA-Z«()»§№.\s,:;-]+$/.test(line)) return false
  return /[А-ЯЁA-Z]{2}/.test(line)
}

// Номер страницы в колонтитуле — отдельная строка из 1-3 цифр.
function isPageNumber(line: string): boolean {
  return /^\d{1,3}$/.test(line)
}

// Склеивает строку-перенос с предыдущей: дефис в конце предыдущей и слово
// в начале текущей означают перенос слова, а не перечисление.
function joinLines(prev: string, next: string): string {
  const prevEnd = prev.length - 1
  if (prev[prevEnd] === "-" && prevEnd > 0 && /[-—–\s]/.test(prev[prevEnd - 1]) === false) {
    return prev.slice(0, prevEnd) + next
  }
  return `${prev} ${next}`
}

// Разбирает сырой текст страницы в блоки-абзацы, попутно собирая разорванные
// переносами строки в нормальные абзацы.
export function formatPageText(raw: string): PageBlock[] {
  const normalized = raw.replace(/\r\n?/g, "\n").replace(/\u00A0/g, " ")
  const blocks: PageBlock[] = []
  let paragraph = ""

  const flush = () => {
    if (paragraph) {
      blocks.push({ kind: "text", text: paragraph })
      paragraph = ""
    }
  }

  for (const block of normalized.split(/\n\s*\n+/)) {
    for (const rawLine of block.split("\n")) {
      const line = rawLine.trim().replace(/\s+/g, " ")
      if (!line || isPageNumber(line)) continue
      if (looksLikeHeading(line)) {
        flush()
        blocks.push({ kind: "heading", text: line })
        continue
      }
      if (!paragraph) {
        paragraph = line
        continue
      }
      // Новый нумерованный пункт — начинаем новый абзац, иначе доклеиваем строку.
      if (ITEM_START.test(line)) {
        flush()
        paragraph = line
        continue
      }
      paragraph = joinLines(paragraph, line)
    }
    flush()
  }
  return blocks
}
