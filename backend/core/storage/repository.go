package storage

import (
	"context"
	"database/sql"
	"fmt"
	"time"
)

// timeLayout — формат, в котором CURRENT_TIMESTAMP пишет SQLite. Явные даты (демо-кейсы)
// пишем в том же формате, чтобы сортировка по created_at в одной колонке была согласованной.
const timeLayout = "2006-01-02 15:04:05"

type Tender struct {
	ID           string    `json:"id"`
	TenderNumber string    `json:"tender_number"`
	Title        string    `json:"title"`
	Customer     string    `json:"customer"`
	Price        float64   `json:"price"`
	LawType      string    `json:"law_type"`
	FilePath     *string   `json:"file_path,omitempty"`
	CreatedAt    time.Time `json:"created_at"`
}

type Audit struct {
	ID          string    `json:"id"`
	TenderID    string    `json:"tender_id"`
	Status      string    `json:"status"`
	RedCount    int       `json:"red_count"`
	YellowCount int       `json:"yellow_count"`
	GreenCount  int       `json:"green_count"`
	CreatedAt   time.Time `json:"created_at"`
}

type RiskItem struct {
	ID             string  `json:"id"`
	AuditID        string  `json:"audit_id,omitempty"`
	Category       string  `json:"category"`
	Level          string  `json:"level"`
	Title          string  `json:"title"`
	Description    string  `json:"description"`
	Recommendation *string `json:"recommendation,omitempty"`
	Quote          *string `json:"quote,omitempty"`
	PageNumber     *int    `json:"page_number,omitempty"`
	ClauseNumber   *string `json:"clause_number,omitempty"`
}

// Page — текст одной страницы документа (для подсветки цитаты на фронте).
type Page struct {
	Number int
	Text   string
}

// AuditListItem — строка истории проверок (аудит + паспорт закупки).
type AuditListItem struct {
	ID           string
	TenderNumber string
	Title        string
	Customer     string
	Price        float64
	LawType      string
	Status       string
	RedCount     int
	YellowCount  int
	GreenCount   int
	CreatedAt    time.Time
}

type TenderRepository interface {
	Create(ctx context.Context, t *Tender) error
	GetByID(ctx context.Context, id string) (*Tender, error)
}

type AuditRepository interface {
	Create(ctx context.Context, a *Audit) error
	// CreateWithTender атомарно создаёт закупку и проверку (одной транзакцией).
	CreateWithTender(ctx context.Context, t *Tender, a *Audit) error
	// CreateCompleted атомарно создаёт закупку и уже завершённую проверку с рисками и страницами
	// (используется для демо-кейсов). Счётчики и статус completed выставляются автоматически.
	CreateCompleted(ctx context.Context, t *Tender, a *Audit, items []RiskItem, pages []Page) error
	GetByID(ctx context.Context, id string) (*Audit, error)
	// List возвращает все проверки от новых к старым.
	List(ctx context.Context) ([]AuditListItem, error)
	UpdateStatus(ctx context.Context, id, status string) error
	// Complete атомарно сохраняет риски и страницы, пересчитывает счётчики и ставит статус completed.
	Complete(ctx context.Context, auditID string, items []RiskItem, pages []Page) error
	// FailStale переводит все проверки в статусе processing/created в failed
	// (нужно при старте сервера: фоновые задачи после перезапуска не продолжаются).
	FailStale(ctx context.Context) (int64, error)
}

type RiskItemRepository interface {
	Create(ctx context.Context, r *RiskItem) error
	ListByAudit(ctx context.Context, auditID string) ([]RiskItem, error)
	// ListByAuditFiltered фильтрует по уровню и/или категории (пустая строка — без фильтра).
	ListByAuditFiltered(ctx context.Context, auditID, level, category string) ([]RiskItem, error)
}

type PageRepository interface {
	// Get возвращает текст страницы; sql.ErrNoRows, если такой страницы нет.
	Get(ctx context.Context, auditID string, number int) (*Page, error)
	// Count возвращает число сохранённых страниц и максимальный номер страницы.
	Count(ctx context.Context, auditID string) (count, maxNumber int, err error)
}

// Repositories — набор репозиториев. Для PostgreSQL достаточно новых
// реализаций интерфейсов (плейсхолдеры $1.. вместо ?).
type Repositories struct {
	Tenders   TenderRepository
	Audits    AuditRepository
	RiskItems RiskItemRepository
	Pages     PageRepository
}

func NewSQLiteRepositories(db *sql.DB) *Repositories {
	return &Repositories{
		Tenders:   &sqlTenders{db},
		Audits:    &sqlAudits{db},
		RiskItems: &sqlRiskItems{db},
		Pages:     &sqlPages{db},
	}
}

// ---- tenders ----

type sqlTenders struct{ db *sql.DB }

func (r *sqlTenders) Create(ctx context.Context, t *Tender) error {
	_, err := r.db.ExecContext(ctx,
		`INSERT INTO tenders (id, tender_number, title, customer, price, law_type, file_path)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		t.ID, t.TenderNumber, t.Title, t.Customer, t.Price, t.LawType, t.FilePath)
	return err
}

func (r *sqlTenders) GetByID(ctx context.Context, id string) (*Tender, error) {
	t := &Tender{}
	err := r.db.QueryRowContext(ctx,
		`SELECT id, tender_number, title, customer, price, law_type, file_path, created_at
		 FROM tenders WHERE id = ?`, id).
		Scan(&t.ID, &t.TenderNumber, &t.Title, &t.Customer, &t.Price, &t.LawType, &t.FilePath, &t.CreatedAt)
	if err != nil {
		return nil, err
	}
	return t, nil
}

// ---- audits ----

type sqlAudits struct{ db *sql.DB }

func (r *sqlAudits) Create(ctx context.Context, a *Audit) error {
	_, err := r.db.ExecContext(ctx,
		`INSERT INTO audits (id, tender_id, status, red_count, yellow_count, green_count)
		 VALUES (?, ?, ?, ?, ?, ?)`,
		a.ID, a.TenderID, a.Status, a.RedCount, a.YellowCount, a.GreenCount)
	return err
}

func (r *sqlAudits) GetByID(ctx context.Context, id string) (*Audit, error) {
	a := &Audit{}
	err := r.db.QueryRowContext(ctx,
		`SELECT id, tender_id, status, red_count, yellow_count, green_count, created_at
		 FROM audits WHERE id = ?`, id).
		Scan(&a.ID, &a.TenderID, &a.Status, &a.RedCount, &a.YellowCount, &a.GreenCount, &a.CreatedAt)
	if err != nil {
		return nil, err
	}
	return a, nil
}

func (r *sqlAudits) List(ctx context.Context) ([]AuditListItem, error) {
	// rowid — тай-брейк для проверок, созданных в одну секунду.
	rows, err := r.db.QueryContext(ctx,
		`SELECT a.id, t.tender_number, t.title, t.customer, t.price, t.law_type,
		        a.status, a.red_count, a.yellow_count, a.green_count, a.created_at
		 FROM audits a JOIN tenders t ON t.id = a.tender_id
		 ORDER BY a.created_at DESC, a.rowid DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AuditListItem{}
	for rows.Next() {
		var it AuditListItem
		if err := rows.Scan(&it.ID, &it.TenderNumber, &it.Title, &it.Customer, &it.Price, &it.LawType,
			&it.Status, &it.RedCount, &it.YellowCount, &it.GreenCount, &it.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

// sqlExecer — общий интерфейс *sql.DB и *sql.Tx.
type sqlExecer interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
}

func insertTender(ctx context.Context, tx sqlExecer, t *Tender) error {
	if t.CreatedAt.IsZero() {
		_, err := tx.ExecContext(ctx,
			`INSERT INTO tenders (id, tender_number, title, customer, price, law_type, file_path)
			 VALUES (?, ?, ?, ?, ?, ?, ?)`,
			t.ID, t.TenderNumber, t.Title, t.Customer, t.Price, t.LawType, t.FilePath)
		return err
	}
	_, err := tx.ExecContext(ctx,
		`INSERT INTO tenders (id, tender_number, title, customer, price, law_type, file_path, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		t.ID, t.TenderNumber, t.Title, t.Customer, t.Price, t.LawType, t.FilePath, t.CreatedAt.UTC().Format(timeLayout))
	return err
}

func insertAudit(ctx context.Context, tx sqlExecer, a *Audit) error {
	if a.CreatedAt.IsZero() {
		_, err := tx.ExecContext(ctx,
			`INSERT INTO audits (id, tender_id, status, red_count, yellow_count, green_count)
			 VALUES (?, ?, ?, ?, ?, ?)`,
			a.ID, a.TenderID, a.Status, a.RedCount, a.YellowCount, a.GreenCount)
		return err
	}
	_, err := tx.ExecContext(ctx,
		`INSERT INTO audits (id, tender_id, status, red_count, yellow_count, green_count, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?)`,
		a.ID, a.TenderID, a.Status, a.RedCount, a.YellowCount, a.GreenCount, a.CreatedAt.UTC().Format(timeLayout))
	return err
}

// saveResult сохраняет риски и страницы и переводит проверку в completed (в рамках tx).
func saveResult(ctx context.Context, tx sqlExecer, auditID string, items []RiskItem, pages []Page) error {
	var red, yellow, green int
	for i := range items {
		ri := &items[i]
		if ri.ID == "" {
			ri.ID = NewID()
		}
		ri.AuditID = auditID
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO risk_items (id, audit_id, category, level, title, description, recommendation, quote, page_number, clause_number)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			ri.ID, ri.AuditID, ri.Category, ri.Level, ri.Title, ri.Description,
			ri.Recommendation, ri.Quote, ri.PageNumber, ri.ClauseNumber); err != nil {
			return err
		}
		switch ri.Level {
		case "red":
			red++
		case "yellow":
			yellow++
		case "green":
			green++
		}
	}
	for _, p := range pages {
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO audit_pages (audit_id, page_number, text) VALUES (?, ?, ?)`,
			auditID, p.Number, p.Text); err != nil {
			return fmt.Errorf("page %d: %w", p.Number, err)
		}
	}
	res, err := tx.ExecContext(ctx,
		`UPDATE audits SET status = 'completed', red_count = ?, yellow_count = ?, green_count = ? WHERE id = ?`,
		red, yellow, green, auditID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return sql.ErrNoRows
	}
	return nil
}

func (r *sqlAudits) CreateWithTender(ctx context.Context, t *Tender, a *Audit) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := insertTender(ctx, tx, t); err != nil {
		return err
	}
	if err := insertAudit(ctx, tx, a); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *sqlAudits) CreateCompleted(ctx context.Context, t *Tender, a *Audit, items []RiskItem, pages []Page) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := insertTender(ctx, tx, t); err != nil {
		return err
	}
	a.Status = "processing" // saveResult переведёт в completed вместе со счётчиками
	if err := insertAudit(ctx, tx, a); err != nil {
		return err
	}
	if err := saveResult(ctx, tx, a.ID, items, pages); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *sqlAudits) Complete(ctx context.Context, auditID string, items []RiskItem, pages []Page) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := saveResult(ctx, tx, auditID, items, pages); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *sqlAudits) FailStale(ctx context.Context) (int64, error) {
	res, err := r.db.ExecContext(ctx,
		`UPDATE audits SET status = 'failed' WHERE status IN ('created', 'processing')`)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

func (r *sqlAudits) UpdateStatus(ctx context.Context, id, status string) error {
	_, err := r.db.ExecContext(ctx, `UPDATE audits SET status = ? WHERE id = ?`, status, id)
	return err
}

// ---- risk items ----

type sqlRiskItems struct{ db *sql.DB }

func (r *sqlRiskItems) Create(ctx context.Context, ri *RiskItem) error {
	_, err := r.db.ExecContext(ctx,
		`INSERT INTO risk_items (id, audit_id, category, level, title, description, recommendation, quote, page_number, clause_number)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		ri.ID, ri.AuditID, ri.Category, ri.Level, ri.Title, ri.Description,
		ri.Recommendation, ri.Quote, ri.PageNumber, ri.ClauseNumber)
	return err
}

func (r *sqlRiskItems) ListByAudit(ctx context.Context, auditID string) ([]RiskItem, error) {
	return r.ListByAuditFiltered(ctx, auditID, "", "")
}

func (r *sqlRiskItems) ListByAuditFiltered(ctx context.Context, auditID, level, category string) ([]RiskItem, error) {
	q := `SELECT id, audit_id, category, level, title, description, recommendation, quote, page_number, clause_number
	      FROM risk_items WHERE audit_id = ?`
	args := []any{auditID}
	if level != "" {
		q += ` AND level = ?`
		args = append(args, level)
	}
	if category != "" {
		q += ` AND category = ?`
		args = append(args, category)
	}
	q += ` ORDER BY rowid`
	rows, err := r.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []RiskItem
	for rows.Next() {
		var ri RiskItem
		if err := rows.Scan(&ri.ID, &ri.AuditID, &ri.Category, &ri.Level, &ri.Title, &ri.Description,
			&ri.Recommendation, &ri.Quote, &ri.PageNumber, &ri.ClauseNumber); err != nil {
			return nil, err
		}
		out = append(out, ri)
	}
	return out, rows.Err()
}

// ---- pages ----

type sqlPages struct{ db *sql.DB }

func (r *sqlPages) Get(ctx context.Context, auditID string, number int) (*Page, error) {
	p := &Page{}
	err := r.db.QueryRowContext(ctx,
		`SELECT page_number, text FROM audit_pages WHERE audit_id = ? AND page_number = ?`,
		auditID, number).Scan(&p.Number, &p.Text)
	if err != nil {
		return nil, err
	}
	return p, nil
}

func (r *sqlPages) Count(ctx context.Context, auditID string) (int, int, error) {
	var count, maxNum sql.NullInt64
	err := r.db.QueryRowContext(ctx,
		`SELECT COUNT(*), MAX(page_number) FROM audit_pages WHERE audit_id = ?`, auditID).Scan(&count, &maxNum)
	return int(count.Int64), int(maxNum.Int64), err
}
