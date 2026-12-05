const WHITESPACE_RUN = /\s+/g

function isWhitespace(ch: string): boolean {
  return /\s/.test(ch)
}

// Возвращает [start, end) проблемной фразы внутри текста страницы или null,
// если фраза не найдена. Учитывает разницу регистров и переносов строк,
// типичную для текста, извлечённого из PDF.
export function findQuoteRange(text: string, quote: string): [number, number] | null {
  const needle = quote.trim()
  if (!text || !needle) return null

  const exact = text.indexOf(needle)
  if (exact !== -1) return [exact, exact + needle.length]

  const ci = text.toLowerCase().indexOf(needle.toLowerCase())
  if (ci !== -1) return [ci, ci + needle.length]

  // Нормализуем пробельные символы к одному пробелу, запоминая карту
  // «символ нормализованной строки -> позиция в оригинале».
  let normalized = ""
  const map: number[] = []
  let inRun = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (isWhitespace(ch)) {
      if (inRun) continue
      inRun = true
      normalized += " "
      map.push(i)
    } else {
      inRun = false
      normalized += ch.toLowerCase()
      map.push(i)
    }
  }

  const normalizedNeedle = needle.toLowerCase().replace(WHITESPACE_RUN, " ").trim()
  if (!normalizedNeedle) return null

  const idx = normalized.indexOf(normalizedNeedle)
  if (idx === -1) return null

  const start = map[idx]
  const end = map[idx + normalizedNeedle.length - 1] + 1
  return [start, end]
}
