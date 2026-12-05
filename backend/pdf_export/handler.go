package pdfexport

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	"tenderscope/backend/core/storage"
)

var unsafeFilename = regexp.MustCompile(`[^A-Za-z0-9_.-]`)

// numericClause — чистый номер пункта вида "4", "4.3", "4.3.1" (опционально с точкой в конце).
var numericClause = regexp.MustCompile(`^\d+(?:\.\d+)*\.?$`)

// categoryLabels — человекочитаемые названия категорий (5 категорий из ТЗ).
// Основные коды совпадают с ml/inference/analyzer.py и контрактом:
// payment, fines, licenses, delivery, termination. Остальные ключи — запасные
// синонимы. Неизвестный код выводится как есть, чтобы отчёт не терял данные.
var categoryLabels = map[string]string{
	"payment":      "Финансы и оплата",
	"fines":        "Штрафы и пени",
	"licenses":     "Скрытые требования",
	"delivery":     "Сроки и приёмка",
	"termination":  "Расторжение и гарантии",
	"penalty":      "Штрафы и пени",
	"penalties":    "Штрафы и пени",
	"requirements": "Скрытые требования",
	"hidden":       "Скрытые требования",
}

func categoryLabel(code string) string {
	if l, ok := categoryLabels[code]; ok {
		return l
	}
	return code
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// reportFromStorage превращает записи БД в данные для PDF.
func reportFromStorage(a *storage.Audit, t *storage.Tender, items []storage.RiskItem) Report {
	rep := Report{
		CheckedAt: a.CreatedAt,
		Number:    t.TenderNumber,
		Title:     t.Title,
		Customer:  t.Customer,
		NMCK:      t.Price,
		Law:       t.LawType,
	}
	for _, it := range items {
		page := 0
		if it.PageNumber != nil {
			page = *it.PageNumber
		}
		rep.Risks = append(rep.Risks, Risk{
			Level:          it.Level,
			Category:       categoryLabel(it.Category),
			Title:          it.Title,
			Danger:         it.Description,
			Recommendation: deref(it.Recommendation),
			Quote:          deref(it.Quote),
			Clause:         clauseLabel(deref(it.ClauseNumber)),
			Page:           page,
		})
	}
	return rep
}

// clauseLabel добавляет префикс «п. » только к чисто числовым номерам пунктов
// ("4.3", "4.3.1"). Всё остальное остаётся как есть:
//   - уже с префиксом: "п. 4.3", "п.4.3", "пункт 4.3" (чтобы не было «п. п. 4.3»);
//   - названия разделов без номера пункта: "Преамбула", "Раздел III", "Приложение № 2";
//   - составные ссылки: "Раздел III, п. 3.5", "Приложение № 1, п. 6.1".
func clauseLabel(n string) string {
	n = strings.TrimSpace(n)
	if n == "" {
		return ""
	}
	if numericClause.MatchString(n) {
		return "п. " + n
	}
	return n
}

func writeError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(map[string]string{"error": msg}); err != nil {
		log.Printf("pdf_export: write error response: %v", err)
	}
}

// loadReport возвращает отчёт по id. sql.ErrNoRows означает «аудита нет».
func loadReport(ctx context.Context, repos *storage.Repositories, id string) (Report, string, error) {

	a, err := repos.Audits.GetByID(ctx, id)
	if err != nil {
		return Report{}, "", err
	}
	if a.Status != "completed" {
		return Report{}, a.Status, nil
	}
	t, err := repos.Tenders.GetByID(ctx, a.TenderID)
	if err != nil {
		return Report{}, "", fmt.Errorf("tender %s: %w", a.TenderID, err)
	}
	items, err := repos.RiskItems.ListByAudit(ctx, a.ID)
	if err != nil {
		return Report{}, "", fmt.Errorf("risk items: %w", err)
	}
	return reportFromStorage(a, t, items), a.Status, nil
}

// NewHandler — GET /api/audits/{id}/pdf (роутер chi).
//
//	200 application/pdf  — отчёт готов
//	404                  — аудита с таким id нет
//	409                  — аудит ещё не завершён (created/processing) или завершился ошибкой
//	500                  — внутренняя ошибка
func NewHandler(repos *storage.Repositories) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := chi.URLParam(r, "id")

		rep, status, err := loadReport(r.Context(), repos, id)
		if errors.Is(err, sql.ErrNoRows) {
			writeError(w, http.StatusNotFound, "audit not found")
			return
		}
		if err != nil {
			log.Printf("pdf_export: load audit %q: %v", id, err)
			writeError(w, http.StatusInternalServerError, "internal error")
			return
		}
		if status != "completed" {
			writeError(w, http.StatusConflict, "audit is not completed: "+status)
			return
		}

		data, err := Generate(rep)
		if err != nil {
			log.Printf("pdf_export: generate %q: %v", id, err)
			writeError(w, http.StatusInternalServerError, "pdf generation failed")
			return
		}

		h := w.Header()
		h.Set("Content-Type", "application/pdf")
		h.Set("Content-Disposition",
			fmt.Sprintf(`attachment; filename="tenderscope_%s.pdf"`, unsafeFilename.ReplaceAllString(id, "_")))
		h.Set("Content-Length", strconv.Itoa(len(data)))
		w.WriteHeader(http.StatusOK)
		if _, err := w.Write(data); err != nil {
			log.Printf("pdf_export: write pdf %q: %v", id, err)
		}
	}
}
