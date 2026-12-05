package pdfexport

import (
	"bytes"
	"context"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"

	"tenderscope/backend/core/storage"
)

// --- минимальные in-memory реализации репозиториев ---

// Заглушки встраивают интерфейсы репозиториев: методы, которых тест не вызывает
// (Complete, FailStale и т. п.), остаются nil и не мешают компиляции при росте интерфейса.
type fakeAudits struct {
	storage.AuditRepository
	m map[string]*storage.Audit
}

func (f fakeAudits) Create(context.Context, *storage.Audit) error { return nil }
func (f fakeAudits) GetByID(_ context.Context, id string) (*storage.Audit, error) {
	if a, ok := f.m[id]; ok {
		return a, nil
	}
	return nil, sql.ErrNoRows
}

type fakeTenders struct{ storage.TenderRepository }

func (fakeTenders) GetByID(_ context.Context, id string) (*storage.Tender, error) {
	return &storage.Tender{ID: id, TenderNumber: "123", Title: "Тест", Customer: "Заказчик", Price: 1000.5, LawType: "223-ФЗ"}, nil
}

type fakeRisks struct{ storage.RiskItemRepository }

func (fakeRisks) ListByAudit(context.Context, string) ([]storage.RiskItem, error) {
	// recommendation/quote/page/clause = nil — как в БД с NULL
	return []storage.RiskItem{{ID: "r1", Category: "penalty", Level: "red", Title: "Пени", Description: "Описание"}}, nil
}

func newRouter() http.Handler {
	repos := &storage.Repositories{
		Tenders: fakeTenders{},
		Audits: fakeAudits{m: map[string]*storage.Audit{
			"demo-1": {ID: "demo-1", TenderID: "t1", Status: "completed", CreatedAt: time.Now()},
			"done":   {ID: "done", TenderID: "t1", Status: "completed", CreatedAt: time.Now()},
			"busy":   {ID: "busy", TenderID: "t1", Status: "processing"},
		}},
		RiskItems: fakeRisks{},
	}
	r := chi.NewRouter()
	r.Get("/api/audits/{id}/pdf", NewHandler(repos))
	return r
}

func get(t *testing.T, path string) *httptest.ResponseRecorder {
	t.Helper()
	rec := httptest.NewRecorder()
	newRouter().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	return rec
}

func TestHandler_Demo(t *testing.T) {
	rec := get(t, "/api/audits/demo-1/pdf")
	if rec.Code != 200 {
		t.Fatalf("status %d: %s", rec.Code, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/pdf" {
		t.Errorf("content-type %q", ct)
	}
	if cd := rec.Header().Get("Content-Disposition"); cd != `attachment; filename="tenderscope_demo-1.pdf"` {
		t.Errorf("content-disposition %q", cd)
	}
	if !bytes.HasPrefix(rec.Body.Bytes(), []byte("%PDF")) {
		t.Error("body is not a PDF")
	}
}

func TestHandler_DB(t *testing.T) {
	if rec := get(t, "/api/audits/done/pdf"); rec.Code != 200 || !bytes.HasPrefix(rec.Body.Bytes(), []byte("%PDF")) {
		t.Fatalf("status %d", rec.Code)
	}
}

func TestHandler_NotFound(t *testing.T) {
	if rec := get(t, "/api/audits/nope/pdf"); rec.Code != 404 {
		t.Fatalf("want 404, got %d", rec.Code)
	}
}

func TestHandler_NotCompleted(t *testing.T) {
	if rec := get(t, "/api/audits/busy/pdf"); rec.Code != 409 {
		t.Fatalf("want 409, got %d", rec.Code)
	}
}

func TestClauseLabel(t *testing.T) {
	cases := map[string]string{
		"":                       "",
		"  ":                     "",
		"4.3":                    "п. 4.3",
		"п. 4.3":                 "п. 4.3",
		"п.4.3":                  "п.4.3",
		"П. 4.3":                 "П. 4.3",
		"пункт 4.3":              "пункт 4.3",
		"4":                      "п. 4",
		"4.3.1.":                 "п. 4.3.1.",
		"Преамбула":              "Преамбула",
		"Раздел III":             "Раздел III",
		"Приложение № 2":         "Приложение № 2",
		"Раздел III, п. 3.5":     "Раздел III, п. 3.5",
		"Приложение № 1, п. 6.1": "Приложение № 1, п. 6.1",
	}
	for in, want := range cases {
		if got := clauseLabel(in); got != want {
			t.Errorf("clauseLabel(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestCategoryLabel(t *testing.T) {
	cases := map[string]string{
		"payment":     "Финансы и оплата",
		"fines":       "Штрафы и пени",
		"licenses":    "Скрытые требования",
		"delivery":    "Сроки и приёмка",
		"termination": "Расторжение и гарантии",
		"unknown_x":   "unknown_x",
	}
	for in, want := range cases {
		if got := categoryLabel(in); got != want {
			t.Errorf("categoryLabel(%q) = %q, want %q", in, got, want)
		}
	}
}
