package pdfexport

import (
	"bytes"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"tenderscope/backend/core/storage"
)

func sampleReport(nRisks int) Report {
	levels := []string{LevelRed, LevelYellow, LevelGreen}
	r := Report{
		CheckedAt: time.Date(2026, 11, 28, 0, 0, 0, 0, time.UTC),
		Number:    "0173200001426000123",
		Title:     "Поставка серверного оборудования для нужд государственного учреждения",
		Customer:  "ГБУ «Центр информационных технологий»",
		NMCK:      12345678.9,
		Law:       "44-ФЗ",
	}
	for i := 0; i < nRisks; i++ {
		r.Risks = append(r.Risks, Risk{
			Level:          levels[i%3],
			Category:       "Штрафные санкции",
			Title:          fmt.Sprintf("Завышенная неустойка #%d", i+1),
			Danger:         "Неустойка начисляется в одностороннем порядке без ограничения предельной суммы.",
			Recommendation: "Потребовать ограничить неустойку 10% от цены контракта согласно ст. 34 44-ФЗ.",
			Quote:          "Заказчик вправе начислить пеню в размере 1% от цены контракта за каждый день просрочки.",
			Clause:         fmt.Sprintf("п. 7.%d", i+1),
			Page:           3 + i/4,
		})
	}
	return r
}

func TestGenerate_ProducesPDF(t *testing.T) {
	data, err := Generate(sampleReport(24))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(data, []byte("%PDF")) {
		t.Fatal("output is not a PDF")
	}
	if pages := strings.Count(string(data), "/Type /Page\n"); pages < 2 {
		t.Logf("page count heuristic: %d (проверьте файл глазами)", pages)
	}
	// Для визуальной проверки: PDF_OUT=/tmp/report.pdf go test ./pdf_export/
	if out := os.Getenv("PDF_OUT"); out != "" {
		if err := os.WriteFile(out, data, 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func TestGenerate_NoRisks(t *testing.T) {
	if _, err := Generate(sampleReport(0)); err != nil {
		t.Fatal(err)
	}
}

func TestReportFromStorageUsesOriginalUploadedFilename(t *testing.T) {
	report := reportFromStorage(
		&storage.Audit{CreatedAt: time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)},
		&storage.Tender{Title: "01_delayed_payment.docx"},
		nil,
	)
	if report.Title != "01_delayed_payment.docx" {
		t.Fatalf("PDF report title = %q", report.Title)
	}
}
