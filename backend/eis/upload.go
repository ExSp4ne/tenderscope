package eis

import (
	"archive/zip"
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// MaxUploadSize — максимальный размер загружаемого файла: 25 МиБ.
const MaxUploadSize = 25 << 20

const maxMultipartOverhead = 1 << 20

// UploadHandler — POST /api/upload (multipart/form-data, поле file).
func UploadHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "нужен метод POST"})
		return
	}

	// Ограничиваем всё тело запроса, оставляя 1 МиБ на multipart-заголовки и разделители.
	r.Body = http.MaxBytesReader(w, r.Body, MaxUploadSize+maxMultipartOverhead)
	if err := r.ParseMultipartForm(MaxUploadSize); err != nil {
		if r.MultipartForm != nil {
			_ = r.MultipartForm.RemoveAll()
		}
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) || errors.Is(err, multipart.ErrMessageTooLarge) {
			writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "файл превышает максимально допустимый размер 25 МБ"})
			return
		}
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "ожидается корректный multipart/form-data с файлом в поле file"})
		return
	}
	if r.MultipartForm != nil {
		defer r.MultipartForm.RemoveAll()
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "необходимо приложить файл в поле file"})
		return
	}
	defer file.Close()

	if header.Size > MaxUploadSize {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "файл превышает максимально допустимый размер 25 МБ"})
		return
	}
	if header.Size == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "файл пустой"})
		return
	}

	filename := filepath.Base(strings.ReplaceAll(header.Filename, `\`, "/"))
	if strings.TrimSpace(filename) == "" || filename == "." || strings.ContainsAny(filename, "\x00\r\n") {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "у файла отсутствует корректное имя"})
		return
	}

	ext := strings.ToLower(filepath.Ext(filename))
	if ext != ".pdf" && ext != ".docx" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "разрешены только .pdf и .docx"})
		return
	}

	if err := validateUploadedDocument(file, header.Size, ext); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "файл повреждён или имеет неверный формат"})
		return
	}
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "ошибка чтения файла"})
		return
	}

	dir := UploadDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "не удалось создать папку"})
		return
	}
	// Имя генерируем сами — исходное имя не используется в пути на диске.
	rnd := make([]byte, 4)
	if _, err := rand.Read(rnd); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "не удалось сгенерировать имя файла"})
		return
	}
	path := filepath.Join(dir, fmt.Sprintf("%d_%s%s", time.Now().UnixNano(), hex.EncodeToString(rnd), ext))

	dst, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "не удалось сохранить файл"})
		return
	}
	written, copyErr := io.Copy(dst, file)
	closeErr := dst.Close()
	if copyErr != nil || closeErr != nil || written != header.Size {
		_ = os.Remove(path)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "не удалось полностью сохранить файл"})
		return
	}

	writeJSON(w, http.StatusOK, map[string]string{
		"path":     filepath.ToSlash(path),
		"filename": filename,
	})
}

// validateUploadedDocument проверяет не только сигнатуру, но и минимальную структуру файла.
func validateUploadedDocument(file multipart.File, size int64, ext string) error {
	switch ext {
	case ".pdf":
		return validatePDF(file, size)
	case ".docx":
		return validateDOCX(file, size)
	default:
		return errors.New("unsupported file extension")
	}
}

func validatePDF(file io.ReadSeeker, size int64) error {
	if size < 16 {
		return errors.New("PDF is too small")
	}

	header := make([]byte, 8)
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return err
	}
	if _, err := io.ReadFull(file, header); err != nil {
		return err
	}
	if !bytes.HasPrefix(header, []byte("%PDF-")) || header[5] < '1' || header[5] > '9' || header[6] != '.' || header[7] < '0' || header[7] > '9' {
		return errors.New("invalid PDF header")
	}

	tailSize := int64(1024)
	if size < tailSize {
		tailSize = size
	}
	if _, err := file.Seek(size-tailSize, io.SeekStart); err != nil {
		return err
	}
	tail := make([]byte, tailSize)
	if _, err := io.ReadFull(file, tail); err != nil {
		return err
	}
	eof := bytes.LastIndex(tail, []byte("%%EOF"))
	if eof < 0 {
		return errors.New("PDF trailer is missing")
	}
	startxref := bytes.LastIndex(tail[:eof], []byte("startxref"))
	if startxref < 0 {
		return errors.New("PDF trailer is missing")
	}
	offsetFields := strings.Fields(string(tail[startxref+len("startxref") : eof]))
	if len(offsetFields) == 0 {
		return errors.New("PDF xref offset is missing")
	}
	xrefOffset, err := strconv.ParseInt(offsetFields[0], 10, 64)
	if err != nil || xrefOffset < 0 || xrefOffset >= size {
		return errors.New("invalid PDF xref offset")
	}
	if _, err := file.Seek(xrefOffset, io.SeekStart); err != nil {
		return err
	}
	probeSize := int64(1024)
	if size-xrefOffset < probeSize {
		probeSize = size - xrefOffset
	}
	probe := make([]byte, probeSize)
	n, readErr := file.Read(probe)
	if n == 0 || (readErr != nil && readErr != io.EOF) {
		return errors.New("cannot read PDF xref section")
	}
	probe = bytes.TrimSpace(probe[:n])
	if !bytes.HasPrefix(probe, []byte("xref")) && !bytes.Contains(probe, []byte("/Type /XRef")) {
		return errors.New("PDF xref section is invalid")
	}
	return nil
}

func validateDOCX(file multipart.File, size int64) error {
	reader, err := zip.NewReader(file, size)
	if err != nil {
		return err
	}

	required := map[string]bool{
		"[Content_Types].xml": false,
		"word/document.xml":   false,
	}
	for _, entry := range reader.File {
		if _, ok := required[entry.Name]; !ok {
			continue
		}
		if entry.UncompressedSize64 == 0 || entry.UncompressedSize64 > 64<<20 {
			return errors.New("invalid DOCX document part size")
		}
		part, err := entry.Open()
		if err != nil {
			return err
		}
		written, readErr := io.Copy(io.Discard, part)
		closeErr := part.Close()
		if readErr != nil || closeErr != nil || uint64(written) != entry.UncompressedSize64 {
			return errors.New("corrupt DOCX document part")
		}
		required[entry.Name] = true
	}
	for name, found := range required {
		if !found {
			return fmt.Errorf("DOCX is missing %s", name)
		}
	}
	return nil
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
