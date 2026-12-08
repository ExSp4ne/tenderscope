package handlers

import (
	"context"
	"database/sql"
	"log"
	"net/http"
	"time"
)

// Health returns an HTTP handler that checks the SQLite connection before reporting readiness.
func Health(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()

		if err := db.PingContext(ctx); err != nil {
			log.Printf("health check: SQLite ping failed: %v", err)
			writeError(w, http.StatusServiceUnavailable, "database unavailable")
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}
