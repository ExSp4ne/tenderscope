package handlers

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"tenderscope/backend/core/storage"
	"tenderscope/backend/eis"
)

type summary struct {
	RedCount    int    `json:"redCount"`
	YellowCount int    `json:"yellowCount"`
	GreenCount  int    `json:"greenCount"`
	Verdict     string `json:"verdict"`
}

type riskItem struct {
	ID             string `json:"id"`
	Category       string `json:"category"`
	Level          string `json:"level"`
	Title          string `json:"title"`
	Description    string `json:"description"`
	Recommendation string `json:"recommendation"`
	Quote          string `json:"quote"`
	PageNumber     int    `json:"pageNumber"`
	ClauseNumber   string `json:"clauseNumber"`
}

type auditResponse struct {
	ID           string     `json:"id"`
	TenderNumber string     `json:"tenderNumber"`
	Title        string     `json:"title"`
	Customer     string     `json:"customer"`
	Price        float64    `json:"price"`
	LawType      string     `json:"lawType"`
	Status       string     `json:"status"`
	Summary      summary    `json:"summary"`
	Risks        []riskItem `json:"risks"`
}

// auditListItem — строка истории проверок (GET /api/audits).
type auditListItem struct {
	ID           string  `json:"id"`
	TenderNumber string  `json:"tenderNumber"`
	Title        string  `json:"title"`
	Customer     string  `json:"customer"`
	Price        float64 `json:"price"`
	LawType      string  `json:"lawType"`
	Status       string  `json:"status"`
	RedCount     int     `json:"redCount"`
	YellowCount  int     `json:"yellowCount"`
	GreenCount   int     `json:"greenCount"`
	CreatedAt    string  `json:"createdAt"`
}

// pageRisk — риск, цитата которого находится на странице (для подсветки на фронте).
type pageRisk struct {
	ID           string `json:"id"`
	Level        string `json:"level"`
	Quote        string `json:"quote"`
	ClauseNumber string `json:"clauseNumber"`
}

type pageResponse struct {
	AuditID    string     `json:"auditId"`
	Page       int        `json:"page"`
	TotalPages int        `json:"totalPages"`
	Text       string     `json:"text"`
	Risks      []pageRisk `json:"risks"`
}

// Допустимые значения фильтров GET /api/audits/{id}.
var (
	validLevels     = map[string]bool{"red": true, "yellow": true, "green": true}
	validCategories = map[string]bool{"payment": true, "fines": true, "licenses": true, "delivery": true, "termination": true}
)

func writeJSON(w http.ResponseWriter, status int, v any) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		log.Printf("encode json: %v", err)
		http.Error(w, `{"error":"internal error"}`, http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if _, err := w.Write(buf.Bytes()); err != nil {
		log.Printf("write response: %v", err)
	}
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

// Submitter ставит проверку в очередь фонового воркера (реализует worker.Runner).
type Submitter interface {
	Submit(auditID, filePath, lawType string) error
}

const (
	// DefaultDownloadTimeout — сколько POST /api/audits ждёт ответа ЕИС.
	DefaultDownloadTimeout = 15 * time.Second
	// maxParallelDownloads ограничивает число одновременных (в т.ч. «зависших» после таймаута) загрузок.
	maxParallelDownloads = 4
)

// Audits — хендлеры /api/audits. Download и DownloadTimeout подменяются в тестах.
type Audits struct {
	Repos           *storage.Repositories
	Runner          Submitter
	Download        func(tenderNumber string) (filePath string, meta eis.TenderMeta, err error)
	DownloadTimeout time.Duration

	downloads chan struct{} // семафор параллельных загрузок из ЕИС
}

// NewAudits создаёт хендлеры с боевой загрузкой из ЕИС.
func NewAudits(repos *storage.Repositories, runner Submitter) *Audits {
	return &Audits{
		Repos:           repos,
		Runner:          runner,
		Download:        eis.DownloadTenderFiles,
		DownloadTimeout: DefaultDownloadTimeout,
		downloads:       make(chan struct{}, maxParallelDownloads),
	}
}

// List — GET /api/audits: история проверок от новых к старым.
func (h *Audits) List(w http.ResponseWriter, r *http.Request) {
	items, err := h.Repos.Audits.List(r.Context())
	if err != nil {
		log.Printf("list audits: %v", err)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	out := make([]auditListItem, 0, len(items))
	for _, it := range items {
		out = append(out, auditListItem{
			ID: it.ID, TenderNumber: it.TenderNumber, Title: it.Title, Customer: it.Customer,
			Price: it.Price, LawType: it.LawType, Status: it.Status,
			RedCount: it.RedCount, YellowCount: it.YellowCount, GreenCount: it.GreenCount,
			CreatedAt: it.CreatedAt.UTC().Format(time.RFC3339),
		})
	}
	writeJSON(w, http.StatusOK, out)
}

// Get — GET /api/audits/{id}[?level=red|yellow|green][&category=payment|fines|licenses|delivery|termination].
// Фильтры сужают только список risks; summary всегда считается по всей проверке.
func (h *Audits) Get(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	level := r.URL.Query().Get("level")
	category := r.URL.Query().Get("category")
	if level != "" && !validLevels[level] {
		writeError(w, http.StatusBadRequest, "level должен быть red, yellow или green")
		return
	}
	if category != "" && !validCategories[category] {
		writeError(w, http.StatusBadRequest, "category должен быть payment, fines, licenses, delivery или termination")
		return
	}

	ctx := r.Context()
	audit, err := h.Repos.Audits.GetByID(ctx, id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "audit not found")
		return
	}
	if err != nil {
		log.Printf("get audit %s: %v", id, err)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	tender, err := h.Repos.Tenders.GetByID(ctx, audit.TenderID)
	if err != nil {
		log.Printf("get tender %s for audit %s: %v", audit.TenderID, id, err)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	items, err := h.Repos.RiskItems.ListByAuditFiltered(ctx, id, level, category)
	if err != nil {
		log.Printf("list risks for audit %s: %v", id, err)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}

	risks := make([]riskItem, 0, len(items))
	for _, it := range items {
		ri := riskItem{
			ID: it.ID, Category: it.Category, Level: it.Level,
			Title: it.Title, Description: it.Description,
		}
		if it.Recommendation != nil {
			ri.Recommendation = *it.Recommendation
		}
		if it.Quote != nil {
			ri.Quote = *it.Quote
		}
		if it.PageNumber != nil {
			ri.PageNumber = *it.PageNumber
		}
		if it.ClauseNumber != nil {
			ri.ClauseNumber = *it.ClauseNumber
		}
		risks = append(risks, ri)
	}
	writeJSON(w, http.StatusOK, auditResponse{
		ID:           audit.ID,
		TenderNumber: tender.TenderNumber,
		Title:        tender.Title,
		Customer:     tender.Customer,
		Price:        tender.Price,
		LawType:      tender.LawType,
		Status:       audit.Status,
		Summary: summary{
			RedCount:    audit.RedCount,
			YellowCount: audit.YellowCount,
			GreenCount:  audit.GreenCount,
			Verdict:     verdict(audit),
		},
		Risks: risks,
	})
}

// GetPage — GET /api/audits/{id}/pages/{page}: текст страницы и риски, цитаты которых на ней.
func (h *Audits) GetPage(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	n, err := strconv.Atoi(chi.URLParam(r, "page"))
	if err != nil || n < 1 {
		writeError(w, http.StatusBadRequest, "номер страницы должен быть целым числом от 1")
		return
	}
	ctx := r.Context()
	if _, err := h.Repos.Audits.GetByID(ctx, id); errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "audit not found")
		return
	} else if err != nil {
		log.Printf("get audit %s: %v", id, err)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	page, err := h.Repos.Pages.Get(ctx, id, n)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "page not found")
		return
	}
	if err != nil {
		log.Printf("get page %d of audit %s: %v", n, id, err)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	_, total, err := h.Repos.Pages.Count(ctx, id)
	if err != nil {
		log.Printf("count pages of audit %s: %v", id, err)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	items, err := h.Repos.RiskItems.ListByAudit(ctx, id)
	if err != nil {
		log.Printf("list risks for audit %s: %v", id, err)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	risks := make([]pageRisk, 0)
	for _, it := range items {
		if it.PageNumber == nil || *it.PageNumber != n {
			continue
		}
		pr := pageRisk{ID: it.ID, Level: it.Level}
		if it.Quote != nil {
			pr.Quote = *it.Quote
		}
		if it.ClauseNumber != nil {
			pr.ClauseNumber = *it.ClauseNumber
		}
		risks = append(risks, pr)
	}
	writeJSON(w, http.StatusOK, pageResponse{AuditID: id, Page: n, TotalPages: total, Text: page.Text, Risks: risks})
}

func verdict(a *storage.Audit) string {
	if a.Status != "completed" {
		return ""
	}
	switch {
	case a.RedCount > 0:
		return "Высокий риск: обнаружены кабальные условия"
	case a.YellowCount > 0:
		return "Средний риск: есть условия, требующие проверки"
	default:
		return "Существенных рисков не обнаружено"
	}
}
