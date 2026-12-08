package handlers

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"tenderscope/backend/core/storage"
)

func TestHealthPingSQLite(t *testing.T) {
	db, err := storage.Open(filepath.Join(t.TempDir(), "health.db"))
	if err != nil {
		t.Fatal(err)
	}
	handler := Health(db)

	ok := httptest.NewRecorder()
	handler.ServeHTTP(ok, httptest.NewRequest(http.MethodGet, "/api/health", nil))
	if ok.Code != http.StatusOK || !strings.Contains(ok.Body.String(), `"status":"ok"`) {
		t.Fatalf("health check: status %d, body %s", ok.Code, ok.Body)
	}

	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	unavailable := httptest.NewRecorder()
	handler.ServeHTTP(unavailable, httptest.NewRequest(http.MethodGet, "/api/health", nil))
	if unavailable.Code != http.StatusServiceUnavailable || !strings.Contains(unavailable.Body.String(), `"error":"database unavailable"`) {
		t.Fatalf("closed database: status %d, body %s", unavailable.Code, unavailable.Body)
	}
}
