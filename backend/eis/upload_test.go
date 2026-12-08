package eis

import (
	"bytes"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func testPDF(padding int) []byte {
	header := []byte("%PDF-1.7\n")
	spaces := bytes.Repeat([]byte(" "), padding)
	object := []byte("1 0 obj\n<< /Type /Catalog >>\nendobj\n")
	objectOffset := len(header) + len(spaces)
	xrefOffset := objectOffset + len(object)
	xref := []byte(fmt.Sprintf("xref\n0 2\n0000000000 65535 f \n%010d 00000 n \n", objectOffset))
	trailer := []byte("trailer\n<< /Size 2 /Root 1 0 R >>\n")
	suffix := []byte(fmt.Sprintf("startxref\n%d\n%%%%EOF\n", xrefOffset))
	var pdf bytes.Buffer
	pdf.Write(header)
	pdf.Write(spaces)
	pdf.Write(object)
	pdf.Write(xref)
	pdf.Write(trailer)
	pdf.Write(suffix)
	return pdf.Bytes()
}

func testPDFOfSize(size int) []byte {
	padding := size
	for i := 0; i < 10; i++ {
		pdf := testPDF(padding)
		if len(pdf) == size {
			return pdf
		}
		padding += size - len(pdf)
	}
	return nil
}

func doUpload(t *testing.T, filename string, data []byte) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	fw, err := mw.CreateFormFile("file", filename)
	if err != nil {
		t.Fatal(err)
	}
	fw.Write(data)
	mw.Close()

	req := httptest.NewRequest(http.MethodPost, "/api/upload", &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	rec := httptest.NewRecorder()
	UploadHandler(rec, req)
	return rec
}

func uploadedFiles(t *testing.T, dir string) []os.DirEntry {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil && !os.IsNotExist(err) {
		t.Fatal(err)
	}
	return entries
}

func TestUploadHandler_ValidDocx(t *testing.T) {
	_, up := setupEnv(t)
	rec := doUpload(t, "contract.docx", fakeDocx(t))
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d: %s", rec.Code, rec.Body)
	}
	var resp map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	p := resp["path"]
	if resp["filename"] != "contract.docx" {
		t.Errorf("исходное имя не вернулось: %q", resp["filename"])
	}
	if filepath.Ext(p) != ".docx" || filepath.Dir(filepath.FromSlash(p)) != up {
		t.Errorf("неожиданный path %q (UploadDir=%s)", p, up)
	}
	if filepath.Base(filepath.FromSlash(p)) == "contract.docx" {
		t.Error("исходное имя не должно использоваться как техническое имя на диске")
	}
	if !fileExists(filepath.FromSlash(p)) {
		t.Error("файл не сохранён")
	}
}

func TestUploadHandler_ValidPDF(t *testing.T) {
	setupEnv(t)
	pdf := testPDF(0)
	if rec := doUpload(t, "contract.PDF", pdf); rec.Code != http.StatusOK {
		t.Fatalf("status %d: %s", rec.Code, rec.Body)
	}
}

func TestUploadHandler_EmptyAndCorruptFiles(t *testing.T) {
	_, up := setupEnv(t)
	cases := []struct {
		name string
		data []byte
	}{
		{name: "empty.pdf"},
		{name: "broken.pdf", data: []byte("%PDF-1.7\nnot a complete PDF")},
		{name: "broken_xref.pdf", data: []byte("%PDF-1.7\nstartxref\n999999\n%%EOF\n")},
		{name: "broken.docx", data: []byte("PK\x03\x04broken zip")},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rec := doUpload(t, tc.name, tc.data)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("status %d, want 400: %s", rec.Code, rec.Body)
			}
			if !strings.Contains(rec.Header().Get("Content-Type"), "application/json") || !strings.Contains(rec.Body.String(), `"error"`) {
				t.Fatalf("ожидался понятный JSON с ошибкой: %s %s", rec.Header().Get("Content-Type"), rec.Body)
			}
		})
	}
	if n := len(uploadedFiles(t, up)); n != 0 {
		t.Errorf("пустые/битые файлы не должны сохраняться, файлов: %d", n)
	}
}

func TestUploadHandler_MaximumAllowedSize(t *testing.T) {
	setupEnv(t)
	pdf := testPDFOfSize(MaxUploadSize)
	if pdf == nil || len(pdf) != MaxUploadSize {
		t.Fatalf("test fixture size %d, want %d", len(pdf), MaxUploadSize)
	}
	if rec := doUpload(t, "max.pdf", pdf); rec.Code != http.StatusOK {
		t.Fatalf("файл ровно 25 МиБ должен приниматься: %d %s", rec.Code, rec.Body)
	}
}

func TestUploadHandler_TooLarge(t *testing.T) {
	_, up := setupEnv(t)
	big := append([]byte("PK\x03\x04"), bytes.Repeat([]byte("a"), MaxUploadSize+1)...)
	rec := doUpload(t, "big.docx", big)
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status %d, want 413: %s", rec.Code, rec.Body)
	}
	if !strings.Contains(rec.Header().Get("Content-Type"), "application/json") || !strings.Contains(rec.Body.String(), "25 МБ") {
		t.Fatalf("ожидался понятный JSON о лимите 25 МБ: %s %s", rec.Header().Get("Content-Type"), rec.Body)
	}
	if n := len(uploadedFiles(t, up)); n != 0 {
		t.Errorf("слишком большой файл не должен сохраняться, файлов: %d", n)
	}
}

func TestUploadHandler_RenamedExe(t *testing.T) {
	_, up := setupEnv(t)
	exe := append([]byte("MZ\x90\x00"), bytes.Repeat([]byte{0}, 1024)...)
	for _, name := range []string{"virus.docx", "virus.pdf"} {
		rec := doUpload(t, name, exe)
		if rec.Code != http.StatusBadRequest {
			t.Errorf("%s: status %d, want 400", name, rec.Code)
		}
	}
	if n := len(uploadedFiles(t, up)); n != 0 {
		t.Errorf("подделка не должна сохраняться, файлов: %d", n)
	}
}

func TestUploadHandler_WrongExtension(t *testing.T) {
	setupEnv(t)
	if rec := doUpload(t, "run.exe", []byte("MZ\x90\x00")); rec.Code != http.StatusBadRequest {
		t.Fatalf("status %d, want 400", rec.Code)
	}
}

func TestUploadHandler_WrongMethodAndMissingField(t *testing.T) {
	setupEnv(t)
	rec := httptest.NewRecorder()
	UploadHandler(rec, httptest.NewRequest(http.MethodGet, "/api/upload", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Errorf("GET: status %d, want 405", rec.Code)
	}

	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	mw.WriteField("other", "x")
	mw.Close()
	req := httptest.NewRequest(http.MethodPost, "/api/upload", &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	rec = httptest.NewRecorder()
	UploadHandler(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Errorf("без поля file: status %d, want 400", rec.Code)
	}
}
