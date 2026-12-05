// Package pdfexport строит печатный A4-отчёт TenderScope по итогам проверки контракта.
//
// Оформление строгое, деловое, близкое к требованиям ГОСТ к документам:
// поля 30/10/20/20 мм (левое/правое/верхнее/нижнее), шрифт с засечками,
// тонкие чёрные линии, нумерованные разделы. Цветов нет: только чёрный на белом,
// уровень риска передаётся словами («Высокий риск» и т. д.).
//
// Пакет самодостаточен: он не знает про модели БД, на вход получает Report.
// Кириллица работает за счёт встроенных TTF-шрифтов DejaVu Serif (см. fonts/).
package pdfexport

import (
	"bytes"
	_ "embed"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/go-pdf/fpdf"
)

//go:embed fonts/DejaVuSerif.ttf
var fontRegular []byte

//go:embed fonts/DejaVuSerif-Bold.ttf
var fontBold []byte

// Уровни риска («Светофор»).
const (
	LevelRed    = "red"
	LevelYellow = "yellow"
	LevelGreen  = "green"
)

// Risk — один найденный риск.
type Risk struct {
	Level          string // red | yellow | green
	Category       string
	Title          string // краткий заголовок риска (жирным в таблице)
	Danger         string // суть опасности (описание)
	Recommendation string
	Quote          string // дословная цитата из контракта
	Clause         string // пункт контракта, например "п. 7.3"
	Page           int    // страница документа (0 — не указана)
}

// Report — все данные для отчёта.
type Report struct {
	CheckedAt   time.Time // дата проверки; если zero — time.Now()
	Number      string    // номер закупки
	Title       string
	Customer    string
	NMCK        float64 // НМЦК, руб.
	Law         string  // 44-ФЗ / 223-ФЗ
	VerdictText string  // необязательно; по умолчанию строится из счётчиков
	Risks       []Risk
}

const (
	fontFamily = "dejavuserif"

	// Поля по ГОСТ Р 7.0.97-2016: левое 30, правое 10, верхнее 20, нижнее 20 мм.
	marginL      = 30.0
	marginR      = 10.0
	marginTop    = 20.0
	marginBottom = 20.0
	contentW     = 210.0 - marginL - marginR // 170 мм

	bodyLine     = 5.0 // межстрочный интервал основного текста, мм
	tableLine    = 4.2 // межстрочный интервал в таблице рисков, мм
	maxCellRunes = 650
)

type rgb struct{ r, g, b int }

// Отчёт монохромный: только чёрный на белом. Уровень риска передаётся словами.
var (
	colInk   = rgb{0, 0, 0}
	colWhite = rgb{255, 255, 255}
)

func levelWord(level string) string {
	switch level {
	case LevelRed:
		return "Высокий риск"
	case LevelYellow:
		return "Средний риск"
	}
	return "Низкий риск"
}

// Generate возвращает готовый PDF.
func Generate(r Report) ([]byte, error) {
	checked := r.CheckedAt
	if checked.IsZero() {
		checked = time.Now()
	}

	pdf := fpdf.New("P", "mm", "A4", "")
	pdf.SetMargins(marginL, marginTop, marginR)
	pdf.SetCellMargin(0) // отступы внутри ячеек считаем сами
	pdf.SetAutoPageBreak(false, 0)
	pdf.AddUTF8FontFromBytes(fontFamily, "", fontRegular)
	pdf.AddUTF8FontFromBytes(fontFamily, "B", fontBold)
	pdf.AliasNbPages("")
	pdf.SetTitle("TenderScope — отчёт по итогам проверки контракта", true)
	pdf.SetAuthor("TenderScope", true)

	pdf.SetHeaderFunc(func() {
		pdf.SetTextColor(colInk.r, colInk.g, colInk.b)
		pdf.SetFont(fontFamily, "B", 11)
		pdf.SetXY(marginL, 9)
		pdf.CellFormat(contentW/2, 5, "TenderScope", "", 0, "L", false, 0, "")
		pdf.SetFont(fontFamily, "", 9)
		pdf.CellFormat(contentW/2, 5, "Дата проверки: "+checked.Format("02.01.2006"), "", 0, "R", false, 0, "")
		draw(pdf, colInk)
		pdf.SetLineWidth(0.4)
		pdf.Line(marginL, 15.5, marginL+contentW, 15.5)
		pdf.SetY(marginTop)
	})
	pdf.SetFooterFunc(func() {
		pdf.SetY(-15)
		y := pdf.GetY()
		draw(pdf, colInk)
		pdf.SetLineWidth(0.2)
		pdf.Line(marginL, y, marginL+contentW, y)
		pdf.SetXY(marginL, y+1.5)
		pdf.SetFont(fontFamily, "", 8)
		pdf.SetTextColor(colInk.r, colInk.g, colInk.b)
		pdf.CellFormat(contentW-40, 4, "Отчёт по итогам проверки контракта", "", 0, "L", false, 0, "")
		pdf.CellFormat(40, 4, fmt.Sprintf("Страница %d из {nb}", pdf.PageNo()), "", 0, "R", false, 0, "")
		pdf.SetTextColor(colInk.r, colInk.g, colInk.b)
	})

	pdf.AddPage()

	pdf.SetFont(fontFamily, "B", 13)
	pdf.CellFormat(contentW, 8, "ОТЧЁТ ПО ИТОГАМ ПРОВЕРКИ КОНТРАКТА", "", 1, "C", false, 0, "")

	drawPassport(pdf, r)
	drawVerdict(pdf, r)
	drawRisks(pdf, r.Risks)
	drawClosingNote(pdf)

	if err := pdf.Error(); err != nil {
		return nil, fmt.Errorf("pdfexport: %w", err)
	}
	var buf bytes.Buffer
	if err := pdf.Output(&buf); err != nil {
		return nil, fmt.Errorf("pdfexport: output: %w", err)
	}
	return buf.Bytes(), nil
}

// ---------- helpers ----------

func fill(pdf *fpdf.Fpdf, c rgb) { pdf.SetFillColor(c.r, c.g, c.b) }
func draw(pdf *fpdf.Fpdf, c rgb) { pdf.SetDrawColor(c.r, c.g, c.b) }

func truncate(s string, n int) string {
	rs := []rune(strings.TrimSpace(s))
	if len(rs) <= n {
		return string(rs)
	}
	return string(rs[:n-1]) + "…"
}

// lineCount считает, сколько строк займёт text в ячейке шириной w мм при текущем шрифте.
// Собственный подсчёт нужен потому, что fpdf.SplitLines считает UTF-8 по байтам
// и для кириллицы завышает высоту примерно вдвое. Перенос — по пробелам, длинные
// слова режутся по символам (как в MultiCell); небольшой запас 0.3 мм страхует
// от недооценки высоты.
func lineCount(pdf *fpdf.Fpdf, text string, w float64) int {
	limit := w - 0.3
	total := 0
	for _, para := range strings.Split(text, "\n") {
		total += paraLines(pdf, para, limit)
	}
	if total < 1 {
		total = 1
	}
	return total
}

func paraLines(pdf *fpdf.Fpdf, para string, limit float64) int {
	words := strings.Fields(para)
	if len(words) == 0 {
		return 1
	}
	lines, cur := 1, ""
	for _, word := range words {
		// слово длиннее строки — режем по символам
		for pdf.GetStringWidth(word) > limit {
			rs := []rune(word)
			k := 1
			for k < len(rs) && pdf.GetStringWidth(string(rs[:k+1])) <= limit {
				k++
			}
			if cur != "" {
				lines++
			}
			cur = ""
			word = string(rs[k:])
			if word != "" {
				lines++
			}
		}
		if word == "" {
			continue
		}
		cand := word
		if cur != "" {
			cand = cur + " " + word
		}
		if pdf.GetStringWidth(cand) <= limit {
			cur = cand
		} else {
			lines++
			cur = word
		}
	}
	return lines
}

func formatMoney(v float64) string {
	if v <= 0 {
		return "не указана"
	}
	s := strconv.FormatFloat(v, 'f', 2, 64)
	parts := strings.Split(s, ".")
	intPart := parts[0]
	var out []byte
	for i, ch := range []byte(intPart) {
		if i > 0 && (len(intPart)-i)%3 == 0 {
			out = append(out, ' ')
		}
		out = append(out, ch)
	}
	return string(out) + "," + parts[1] + " руб."
}

func sectionTitle(pdf *fpdf.Fpdf, title string) {
	pdf.Ln(4)
	pdf.SetFont(fontFamily, "B", 11)
	pdf.SetTextColor(colInk.r, colInk.g, colInk.b)
	pdf.CellFormat(contentW, 6, title, "", 1, "L", false, 0, "")
	pdf.Ln(1)
}

// ensureSpace переводит на новую страницу, если до нижнего поля меньше need мм.
func ensureSpace(pdf *fpdf.Fpdf, need float64) {
	_, pageH := pdf.GetPageSize()
	if pdf.GetY()+need > pageH-marginBottom {
		pdf.AddPage()
	}
}

// ---------- 1. паспорт закупки ----------

func drawPassport(pdf *fpdf.Fpdf, r Report) {
	sectionTitle(pdf, "1. Паспорт закупки")
	rows := [][2]string{
		{"Номер закупки", r.Number},
		{"Название", r.Title},
		{"Заказчик", r.Customer},
		{"НМЦК", formatMoney(r.NMCK)},
		{"Закон", r.Law},
	}
	const labelW, pad = 38.0, 2.0
	valW := contentW - labelW
	draw(pdf, colInk)
	pdf.SetLineWidth(0.2)
	for _, row := range rows {
		val := truncate(row[1], maxCellRunes)
		if val == "" {
			val = "—"
		}
		pdf.SetFont(fontFamily, "", 10)
		h := float64(lineCount(pdf, val, valW-2*pad))*bodyLine + 2*pad
		ensureSpace(pdf, h)
		y := pdf.GetY()

		fill(pdf, colWhite)
		pdf.Rect(marginL, y, labelW, h, "DF")
		pdf.Rect(marginL+labelW, y, valW, h, "D")

		pdf.SetFont(fontFamily, "B", 10)
		pdf.SetXY(marginL+pad, y+pad)
		pdf.MultiCell(labelW-2*pad, bodyLine, row[0], "", "L", false)
		pdf.SetFont(fontFamily, "", 10)
		pdf.SetXY(marginL+labelW+pad, y+pad)
		pdf.MultiCell(valW-2*pad, bodyLine, val, "", "L", false)
		pdf.SetY(y + h)
	}
}

// ---------- 2. вердикт и счётчики ----------

func countLevels(risks []Risk) (red, yellow, green int) {
	for _, r := range risks {
		switch r.Level {
		case LevelRed:
			red++
		case LevelYellow:
			yellow++
		default:
			green++
		}
	}
	return
}

func drawVerdict(pdf *fpdf.Fpdf, r Report) {
	red, yellow, green := countLevels(r.Risks)

	text := "ЗЕЛЁНЫЙ уровень — существенных рисков не выявлено"
	switch {
	case red > 0:
		text = "КРАСНЫЙ уровень — высокий риск: подписание без доработки не рекомендуется"
	case yellow > 0:
		text = "ЖЁЛТЫЙ уровень — средний риск: требуется внимание юриста"
	}
	if strings.TrimSpace(r.VerdictText) != "" {
		text = r.VerdictText
	}

	sectionTitle(pdf, "2. Результат проверки («Светофор рисков»)")

	// блок вердикта: тонкая рамка и узкая чёрная полоса слева
	const barW, pad = 3.0, 3.0
	pdf.SetFont(fontFamily, "B", 10.5)
	n := lineCount(pdf, text, contentW-barW-2*pad)
	h := float64(n)*bodyLine + 2*pad
	ensureSpace(pdf, h+22)
	y := pdf.GetY()
	fill(pdf, colWhite)
	draw(pdf, colInk)
	pdf.SetLineWidth(0.3)
	pdf.Rect(marginL, y, contentW, h, "DF")
	fill(pdf, colInk)
	pdf.Rect(marginL, y, barW, h, "F")
	pdf.SetTextColor(colInk.r, colInk.g, colInk.b)
	pdf.SetXY(marginL+barW+pad, y+pad)
	pdf.MultiCell(contentW-barW-2*pad, bodyLine, text, "", "L", false)
	pdf.SetY(y + h + 4)

	// три счётчика: 54*3 + 4*2 = 170
	const boxW, gap, boxH = 54.0, 4.0, 15.0
	y = pdf.GetY()
	items := []struct {
		label string
		n     int
	}{
		{"Красные (высокий риск)", red},
		{"Жёлтые (средний риск)", yellow},
		{"Зелёные (низкий риск)", green},
	}
	draw(pdf, colInk)
	pdf.SetLineWidth(0.2)
	for i, it := range items {
		x := marginL + float64(i)*(boxW+gap)
		pdf.Rect(x, y, boxW, boxH, "D")
		fill(pdf, colInk)
		pdf.Rect(x, y, boxW, 1.2, "F")
		pdf.SetTextColor(colInk.r, colInk.g, colInk.b)
		pdf.SetFont(fontFamily, "B", 14)
		pdf.SetXY(x, y+2)
		pdf.CellFormat(boxW, 7, strconv.Itoa(it.n), "", 0, "C", false, 0, "")
		pdf.SetTextColor(colInk.r, colInk.g, colInk.b)
		pdf.SetFont(fontFamily, "", 8)
		pdf.SetXY(x, y+9.5)
		pdf.CellFormat(boxW, 4, it.label, "", 0, "C", false, 0, "")
	}
	pdf.SetY(y + boxH)
}

// ---------- 3. таблица рисков ----------

var (
	colW     = []float64{8, 26, 40, 35, 36, 25} // сумма = 170; последняя — «Пункт / стр.», шире, чтобы «Преамбула»/«Приложение» не рвались
	colTitle = []string{"№", "Категория", "Суть опасности", "Рекомендация", "Цитата", "Пункт /\nстр."}
)

func drawTableHeader(pdf *fpdf.Fpdf) {
	const h = 10.0
	y := pdf.GetY()
	x := marginL
	fill(pdf, colWhite)
	draw(pdf, colInk)
	pdf.SetLineWidth(0.2)
	pdf.SetTextColor(colInk.r, colInk.g, colInk.b)
	pdf.SetFont(fontFamily, "B", 8.5)
	for i, w := range colW {
		pdf.Rect(x, y, w, h, "DF")
		n := lineCount(pdf, colTitle[i], w-1)
		off := (h - float64(n)*tableLine) / 2
		pdf.SetXY(x, y+off)
		pdf.MultiCell(w, tableLine, colTitle[i], "", "C", false)
		x += w
	}
	pdf.SetY(y + h)
}

func levelOrder(l string) int {
	switch l {
	case LevelRed:
		return 0
	case LevelYellow:
		return 1
	}
	return 2
}

func drawRisks(pdf *fpdf.Fpdf, risks []Risk) {
	_, pageH := pdf.GetPageSize()
	// заголовок раздела не оставляем одиноким внизу страницы
	if pdf.GetY()+6+10+25 > pageH-marginBottom {
		pdf.AddPage()
	}
	sectionTitle(pdf, "3. Перечень выявленных рисков")

	if len(risks) == 0 {
		pdf.SetFont(fontFamily, "", 10)
		pdf.CellFormat(contentW, 6, "Рисков не обнаружено.", "", 1, "L", false, 0, "")
		return
	}

	sorted := append([]Risk(nil), risks...)
	sort.SliceStable(sorted, func(i, j int) bool {
		return levelOrder(sorted[i].Level) < levelOrder(sorted[j].Level)
	})

	const pad = 1.5
	drawTableHeader(pdf)

	draw(pdf, colInk)
	pdf.SetLineWidth(0.2)
	for i, rk := range sorted {
		quote := truncate(rk.Quote, maxCellRunes)
		if quote != "" {
			quote = "«" + quote + "»"
		}
		ref := strings.TrimSpace(rk.Clause)
		if rk.Page > 0 {
			if ref != "" {
				ref += "\n"
			}
			ref += "стр. " + strconv.Itoa(rk.Page)
		}
		if ref == "" {
			ref = "—"
		}
		cells := []string{
			strconv.Itoa(i + 1),
			truncate(rk.Category, 300) + "\n" + levelWord(rk.Level),
			truncate(rk.Danger, maxCellRunes),
			truncate(rk.Recommendation, maxCellRunes),
			quote,
			ref,
		}

		title := truncate(rk.Title, 300)
		pdf.SetFont(fontFamily, "B", 8.5)
		titleLines := 0
		if title != "" {
			titleLines = lineCount(pdf, title, colW[2]-2*pad)
		}
		pdf.SetFont(fontFamily, "", 8.5)
		maxLines := 1
		for ci, txt := range cells {
			n := lineCount(pdf, txt, colW[ci]-2*pad)
			if ci == 2 {
				n += titleLines
			}
			if n > maxLines {
				maxLines = n
			}
		}
		h := float64(maxLines)*tableLine + 2*pad

		// Переносим на новую страницу, только если на текущей уже есть контент ниже шапки таблицы.
		if pdf.GetY()+h > pageH-marginBottom && pdf.GetY() > marginTop+12 {
			pdf.AddPage()
			drawTableHeader(pdf)
		}

		y := pdf.GetY()
		x := marginL
		for ci, txt := range cells {
			w := colW[ci]
			if ci == 0 {
				fill(pdf, colWhite)
				pdf.Rect(x, y, w, h, "DF")
				pdf.SetTextColor(colInk.r, colInk.g, colInk.b)
				pdf.SetFont(fontFamily, "B", 8.5)
				pdf.SetXY(x, y+pad)
				pdf.MultiCell(w, tableLine, txt, "", "C", false)
				pdf.SetTextColor(colInk.r, colInk.g, colInk.b)
			} else {
				fill(pdf, colWhite)
				pdf.Rect(x, y, w, h, "DF")
				pdf.SetXY(x+pad, y+pad)
				if ci == 2 && title != "" {
					pdf.SetFont(fontFamily, "B", 8.5)
					pdf.MultiCell(w-2*pad, tableLine, title, "", "L", false)
					pdf.SetX(x + pad)
				}
				pdf.SetFont(fontFamily, "", 8.5)
				pdf.MultiCell(w-2*pad, tableLine, txt, "", "L", false)
			}
			x += w
		}
		pdf.SetY(y + h)
	}
}

func drawClosingNote(pdf *fpdf.Fpdf) {
	ensureSpace(pdf, 10)
	pdf.Ln(5)
	pdf.SetFont(fontFamily, "", 8)
	pdf.SetTextColor(colInk.r, colInk.g, colInk.b)
	pdf.MultiCell(contentW, 4, "Отчёт сформирован автоматически сервисом TenderScope и носит информационный характер.", "", "L", false)
	pdf.SetTextColor(colInk.r, colInk.g, colInk.b)
}
