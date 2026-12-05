package demo

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	"tenderscope/backend/core/storage"
)

func TestCasesAreConsistent(t *testing.T) {
	cs := cases()
	if len(cs) != 3 {
		t.Fatalf("нужно 3 демо-кейса, а их %d", len(cs))
	}
	ids := map[string]bool{}
	for _, c := range cs {
		if ids[c.ID] {
			t.Fatalf("дубль %s", c.ID)
		}
		ids[c.ID] = true
		if c.LawType != "44-ФЗ" && c.LawType != "223-ФЗ" {
			t.Errorf("%s: lawType %q", c.ID, c.LawType)
		}
		pages := buildPages(c)
		if len(pages) != c.TotalPages {
			t.Errorf("%s: страниц %d, ожидалось %d", c.ID, len(pages), c.TotalPages)
		}
		for _, r := range c.Risks {
			if r.Page < 1 || r.Page > c.TotalPages {
				t.Errorf("%s: страница риска %d вне документа", c.ID, r.Page)
				continue
			}
			text := pages[r.Page-1].Text
			if !strings.Contains(text, r.Quote) {
				t.Errorf("%s: цитата %q не найдена на странице %d", c.ID, r.Quote, r.Page)
			}
			if !strings.Contains(text, r.Clause+". ") {
				t.Errorf("%s: пункт %s не найден на странице %d", c.ID, r.Clause, r.Page)
			}
			if r.Level != "red" && r.Level != "yellow" && r.Level != "green" {
				t.Errorf("%s: level %q", c.ID, r.Level)
			}
		}
	}
	if cs[0].LawType != "44-ФЗ" {
		t.Errorf("demo-1 должен быть 44-ФЗ кириллицей, а не %q", cs[0].LawType)
	}
}

func TestSeedIdempotent(t *testing.T) {
	db, err := storage.Open(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err := storage.Migrate(db); err != nil {
		t.Fatal(err)
	}
	repos := storage.NewSQLiteRepositories(db)
	ctx := context.Background()
	for i := 0; i < 2; i++ { // повторный запуск ничего не меняет
		if err := Seed(ctx, repos); err != nil {
			t.Fatal(err)
		}
	}
	list, err := repos.Audits.List(ctx)
	if err != nil || len(list) != 3 {
		t.Fatalf("list: %v %+v", err, list)
	}
	want := map[string][3]int{"demo-1": {2, 1, 1}, "demo-2": {1, 2, 1}, "demo-3": {0, 0, 5}}
	for _, it := range list {
		w := want[it.ID]
		if it.Status != "completed" || it.RedCount != w[0] || it.YellowCount != w[1] || it.GreenCount != w[2] {
			t.Errorf("%s: %+v, ожидалось %v", it.ID, it, w)
		}
	}
	if list[0].ID != "demo-3" || list[2].ID != "demo-1" {
		t.Errorf("порядок от новых к старым нарушен: %s, %s, %s", list[0].ID, list[1].ID, list[2].ID)
	}
	if n, _, _ := repos.Pages.Count(ctx, "demo-2"); n != 58 {
		t.Errorf("demo-2: страниц %d", n)
	}
}
