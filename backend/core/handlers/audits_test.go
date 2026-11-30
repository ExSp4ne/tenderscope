package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"tenderscope/backend/core/demo"
	"tenderscope/backend/core/storage"
	"tenderscope/backend/eis"
)

func get(r http.Handler, url string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, url, nil))
	return rec
}

func seeded(t *testing.T) (*Audits, http.Handler) {
	t.Helper()
	h, _, r, _ := setup(t)
	if err := demo.Seed(context.Background(), h.Repos); err != nil {
		t.Fatal(err)
	}
	return h, r
}

func TestListEmptyIsArray(t *testing.T) {
	_, _, r, _ := setup(t)
	rec := get(r, "/api/audits")
	if rec.Code != 200 || strings.TrimSpace(rec.Body.String()) != "[]" {
		t.Fatalf("%d %q", rec.Code, rec.Body)
	}
}

func TestListHistoryNewestFirst(t *testing.T) {
	h, r := seeded(t)
	// свежая проверка должна оказаться выше демо-кейсов
	tn := &storage.Tender{ID: "live-t", TenderNumber: "0373200009324000999", Title: "Живая", Customer: "ООО", Price: 100, LawType: "223-ФЗ"}
	if err := h.Repos.Audits.CreateWithTender(context.Background(), tn, &storage.Audit{ID: "live-1", TenderID: tn.ID, Status: "processing"}); err != nil {
		t.Fatal(err)
	}

	rec := get(r, "/api/audits")
	if rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	var list []map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	var ids []string
	for _, it := range list {
		ids = append(ids, it["id"].(string))
	}
	if strings.Join(ids, ",") != "live-1,demo-3,demo-2,demo-1" {
		t.Fatalf("порядок: %v", ids)
	}
	for _, key := range []string{"id", "tenderNumber", "title", "customer", "price", "lawType", "status", "redCount", "yellowCount", "greenCount", "createdAt"} {
		if _, ok := list[0][key]; !ok {
			t.Errorf("нет поля %s: %v", key, list[0])
		}
	}
	if list[0]["status"] != "processing" || list[0]["lawType"] != "223-ФЗ" {
		t.Errorf("live: %v", list[0])
	}
	if list[3]["lawType"] != "44-ФЗ" || list[3]["redCount"].(float64) != 2 {
		t.Errorf("demo-1: %v", list[3])
	}
	if _, err := time.Parse(time.RFC3339, list[1]["createdAt"].(string)); err != nil {
		t.Errorf("createdAt не RFC3339: %v", err)
	}
}

func decodeAudit(t *testing.T, rec *httptest.ResponseRecorder) auditResponse {
	t.Helper()
	if rec.Code != 200 {
		t.Fatalf("код %d: %s", rec.Code, rec.Body)
	}
	var a auditResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &a); err != nil {
		t.Fatal(err)
	}
	return a
}

func TestGetFilters(t *testing.T) {
	_, r := seeded(t)

	all := decodeAudit(t, get(r, "/api/audits/demo-1"))
	if len(all.Risks) != 4 || all.Summary.RedCount != 2 {
		t.Fatalf("без фильтра: %+v", all)
	}

	red := decodeAudit(t, get(r, "/api/audits/demo-1?level=red"))
	if len(red.Risks) != 2 || red.Risks[0].Level != "red" || red.Risks[1].Level != "red" {
		t.Fatalf("level=red: %+v", red.Risks)
	}
	// summary описывает всю проверку, а не выборку
	if red.Summary.RedCount != 2 || red.Summary.YellowCount != 1 || red.Summary.GreenCount != 1 {
		t.Fatalf("summary при фильтре: %+v", red.Summary)
	}

	pay := decodeAudit(t, get(r, "/api/audits/demo-1?category=payment"))
	if len(pay.Risks) != 1 || pay.Risks[0].Category != "payment" {
		t.Fatalf("category=payment: %+v", pay.Risks)
	}

	both := decodeAudit(t, get(r, "/api/audits/demo-2?level=yellow&category=licenses"))
	if len(both.Risks) != 1 || both.Risks[0].PageNumber != 44 {
		t.Fatalf("yellow+licenses: %+v", both.Risks)
	}

	empty := get(r, "/api/audits/demo-3?level=red")
	if empty.Code != 200 || !strings.Contains(empty.Body.String(), `"risks":[]`) {
		t.Fatalf("пустая выборка должна быть []: %d %s", empty.Code, empty.Body)
	}

	// пустое значение = нет фильтра
	if a := decodeAudit(t, get(r, "/api/audits/demo-1?level=")); len(a.Risks) != 4 {
		t.Fatalf("level=: %d", len(a.Risks))
	}
	for _, url := range []string{"/api/audits/demo-1?level=blue", "/api/audits/demo-1?level=RED", "/api/audits/demo-1?category=taxes", "/api/audits/demo-1?category=payment&level=x"} {
		if rec := get(r, url); rec.Code != http.StatusBadRequest {
			t.Errorf("%s: ожидался 400, получен %d", url, rec.Code)
		}
	}
	if rec := get(r, "/api/audits/unknown?level=red"); rec.Code != 404 {
		t.Errorf("неизвестный id: %d", rec.Code)
	}
}

func TestDemoCases(t *testing.T) {
	_, r := seeded(t)
	d1 := decodeAudit(t, get(r, "/api/audits/demo-1"))
	if d1.LawType != "44-ФЗ" || d1.Status != "completed" || d1.TenderNumber != "0373200009324000123" {
		t.Fatalf("demo-1: %+v", d1)
	}
	cats := map[string]bool{}
	for _, rk := range d1.Risks {
		cats[rk.Category+"/"+rk.Level] = true
	}
	if !cats["payment/red"] || !cats["fines/red"] {
		t.Fatalf("demo-1 должен содержать отсрочку оплаты и штрафы: %v", cats)
	}
	d2 := decodeAudit(t, get(r, "/api/audits/demo-2"))
	if d2.LawType != "223-ФЗ" || d2.Summary.RedCount != 1 {
		t.Fatalf("demo-2: %+v", d2.Summary)
	}
	hasLic := false
	for _, rk := range d2.Risks {
		hasLic = hasLic || rk.Category == "licenses"
	}
	if !hasLic {
		t.Fatal("demo-2 без лицензий/СРО")
	}
	d3 := decodeAudit(t, get(r, "/api/audits/demo-3"))
	if d3.Summary.RedCount != 0 || d3.Summary.YellowCount != 0 || d3.Summary.GreenCount != 5 ||
		d3.Summary.Verdict != "Существенных рисков не обнаружено" {
		t.Fatalf("demo-3: %+v", d3.Summary)
	}
	// у каждого риска каждого демо-кейса есть страница с его цитатой
	for _, id := range []string{"demo-1", "demo-2", "demo-3"} {
		a := decodeAudit(t, get(r, "/api/audits/"+id))
		for _, rk := range a.Risks {
			rec := get(r, "/api/audits/"+id+"/pages/"+itoa(rk.PageNumber))
			if rec.Code != 200 {
				t.Fatalf("%s стр. %d: %d", id, rk.PageNumber, rec.Code)
			}
			var p pageResponse
			json.Unmarshal(rec.Body.Bytes(), &p)
			if !strings.Contains(p.Text, rk.Quote) {
				t.Errorf("%s: цитата риска %s не на странице %d", id, rk.ID, rk.PageNumber)
			}
		}
	}
}

func itoa(n int) string {
	b, _ := json.Marshal(n)
	return string(b)
}

func TestGetPage(t *testing.T) {
	_, r := seeded(t)
	rec := get(r, "/api/audits/demo-1/pages/18")
	if rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	var p pageResponse
	json.Unmarshal(rec.Body.Bytes(), &p)
	if p.AuditID != "demo-1" || p.Page != 18 || p.TotalPages != 36 {
		t.Fatalf("%+v", p)
	}
	if !strings.Contains(p.Text, "Оплата производится в течение 60 рабочих дней с даты подписания акта.") {
		t.Fatalf("нет цитаты: %s", p.Text)
	}
	if len(p.Risks) != 1 || p.Risks[0].Level != "red" || p.Risks[0].ClauseNumber != "4.3" || p.Risks[0].ID != "demo-1-r1" {
		t.Fatalf("риски страницы: %+v", p.Risks)
	}
	// страница без рисков: risks — пустой массив, не null
	rec = get(r, "/api/audits/demo-1/pages/2")
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"risks":[]`) {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}

	cases := map[string]int{
		"/api/audits/demo-1/pages/37":  404, // дальше конца документа
		"/api/audits/demo-1/pages/0":   400,
		"/api/audits/demo-1/pages/-1":  400,
		"/api/audits/demo-1/pages/abc": 400,
		"/api/audits/nope/pages/1":     404,
	}
	for url, want := range cases {
		if rec := get(r, url); rec.Code != want {
			t.Errorf("%s: ожидался %d, получен %d (%s)", url, want, rec.Code, rec.Body)
		}
	}
}

func TestGetPageWithoutStoredPages(t *testing.T) {
	h, _, r, _ := setup(t)
	tn := &storage.Tender{ID: "t", Title: "x", LawType: "44-ФЗ"}
	h.Repos.Audits.CreateWithTender(context.Background(), tn, &storage.Audit{ID: "a1", TenderID: "t", Status: "completed"})
	rec := get(r, "/api/audits/a1/pages/1")
	if rec.Code != 404 || !strings.Contains(rec.Body.String(), "page not found") {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
}

func TestDownloadTimeout(t *testing.T) {
	h, fr, r, _ := setup(t)
	release := make(chan struct{})
	h.DownloadTimeout = 50 * time.Millisecond
	h.Download = func(string) (string, eis.TenderMeta, error) {
		<-release // «зависший» ЕИС
		return "", eis.TenderMeta{}, errors.New("поздно")
	}
	start := time.Now()
	rec := post(r, `{"tenderNumber":"0373200009324000123"}`)
	if rec.Code != http.StatusGatewayTimeout || !strings.Contains(rec.Body.String(), "ЕИС не ответил") {
		t.Fatalf("ожидался 504: %d %s", rec.Code, rec.Body)
	}
	if d := time.Since(start); d > 2*time.Second {
		t.Fatalf("POST ждал слишком долго: %v", d)
	}
	if len(fr.calls) != 0 {
		t.Fatalf("Submit не должен вызываться: %+v", fr.calls)
	}
	if list, _ := h.Repos.Audits.List(context.Background()); len(list) != 0 {
		t.Fatalf("при таймауте записи в БД быть не должно: %+v", list)
	}
	close(release) // горутина доработает без паники и утечки
}

func TestDownloadParallelLimit(t *testing.T) {
	h, _, r, _ := setup(t)
	release := make(chan struct{})
	var started sync.WaitGroup
	started.Add(maxParallelDownloads)
	h.DownloadTimeout = 30 * time.Millisecond
	h.Download = func(string) (string, eis.TenderMeta, error) {
		started.Done()
		<-release
		return "", eis.TenderMeta{}, errors.New("x")
	}
	// maxParallelDownloads зависших загрузок занимают все слоты
	for i := 0; i < maxParallelDownloads; i++ {
		post(r, `{"tenderNumber":"0373200009324000123"}`)
	}
	started.Wait()
	rec := post(r, `{"tenderNumber":"0373200009324000123"}`)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("ожидался 503, получен %d: %s", rec.Code, rec.Body)
	}
	close(release)
	// после освобождения слоты снова доступны
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if len(h.downloads) == 0 {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}
	if len(h.downloads) != 0 {
		t.Fatal("слоты не освободились")
	}
}

func TestDownloadPanicIsRecovered(t *testing.T) {
	h, _, r, _ := setup(t)
	h.Download = func(string) (string, eis.TenderMeta, error) { panic("boom") }
	rec := post(r, `{"tenderNumber":"0373200009324000123"}`)
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("ожидался 502: %d %s", rec.Code, rec.Body)
	}
}

// Создание проверок параллельно с чтением истории: запускать с -race.
func TestConcurrentCreateAndList(t *testing.T) {
	h, _, r, root := setup(t)
	h.Download = func(n string) (string, eis.TenderMeta, error) {
		p := filepath.Join(root, "tmp", n+".docx")
		return p, eis.TenderMeta{Title: "t", Customer: "c", Law: "44-ФЗ"}, nil
	}
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(2)
		go func() {
			defer wg.Done()
			post(r, `{"tenderNumber":"0373200009324000123"}`)
		}()
		go func() {
			defer wg.Done()
			if rec := get(r, "/api/audits"); rec.Code != 200 {
				t.Errorf("list: %d", rec.Code)
			}
		}()
	}
	wg.Wait()
	list, _ := h.Repos.Audits.List(context.Background())
	if len(list) != 8 {
		t.Fatalf("ожидалось 8 проверок, а их %d", len(list))
	}
}
