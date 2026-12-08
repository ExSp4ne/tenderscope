"""Извлечение текста и таблиц из контрактов PDF и DOCX с сохранением номеров страниц."""
from pathlib import Path
import re
import pdfplumber
from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph

from .noise import is_blank_specification

DOCX_PAGE_MIN_CHARS = 2500
DOCX_PAGE_MAX_CHARS = 3000
PDF_SCAN_MIN_AVG_CHARS = 50
PDF_SCAN_MIN_PAGE_CHARS = 20
PDF_SCAN_MAX_EMPTY_RATIO = 0.8
SPACE_RE = re.compile(r"[ \t]+")


class ScannedPDFError(ValueError):
    """Исключение для PDF без текстового слоя (сканы и изображения)."""


def normalize_line(text):
    if not text:
        return ""
    text = text.replace("\xa0", " ").replace("\u200b", "")
    return SPACE_RE.sub(" ", text).strip()


def format_docx_table(table):
    rows = []
    for row in table.rows:
        cells = []
        seen = set()
        for cell in row.cells:
            cell_id = cell._tc
            if cell_id in seen:
                continue
            seen.add(cell_id)
            value = normalize_line(cell.text.replace("\n", " "))
            cells.append(value)
        rows.append(cells)
    if is_blank_specification(rows):
        return ""
    return "\n".join(" | ".join(filter(None, row)) for row in rows if any(row))


def read_docx(path):
    document = Document(str(path))
    pages = []
    blocks = []
    char_count = 0
    page_number = 1

    for item in document.iter_inner_content():
        if isinstance(item, Paragraph):
            block = normalize_line(item.text)
        elif isinstance(item, Table):
            block = format_docx_table(item)
        else:
            continue
        if not block:
            continue
        if char_count + len(block) > DOCX_PAGE_MAX_CHARS and char_count >= DOCX_PAGE_MIN_CHARS:
            pages.append({"page": page_number, "text": "\n".join(blocks)})
            page_number += 1
            blocks = [block]
            char_count = len(block)
        else:
            blocks.append(block)
            char_count += len(block) + 1

    if blocks:
        pages.append({"page": page_number, "text": "\n".join(blocks)})
    return pages


def is_scanned_pdf(
    page_texts,
    min_avg_chars=PDF_SCAN_MIN_AVG_CHARS,
    min_page_chars=PDF_SCAN_MIN_PAGE_CHARS,
    max_empty_ratio=PDF_SCAN_MAX_EMPTY_RATIO,
):
    """Возвращает True, если PDF похож на скан без текстового слоя."""
    if not page_texts:
        return True
    counts = [sum(ch.isalnum() for ch in text) for text in page_texts]
    avg_chars = sum(counts) / len(counts)
    empty_ratio = sum(1 for c in counts if c < min_page_chars) / len(counts)
    return avg_chars < min_avg_chars or empty_ratio >= max_empty_ratio


def read_pdf(path):
    pages = []
    all_page_texts = []
    with pdfplumber.open(str(path)) as pdf:
        for page_number, page in enumerate(pdf.pages, start=1):
            lines = []
            original_text = page.extract_text() or ""
            tables = page.find_tables()
            ignored_boxes = []
            retained_tables = []
            for table in tables:
                rows = [[normalize_line((cell or "").replace("\n", " ")) for cell in row]
                        for row in table.extract()]
                if is_blank_specification(rows):
                    ignored_boxes.append(table.bbox)
                else:
                    retained_tables.append(rows)

            def outside_blank_tables(obj):
                if obj["object_type"] != "char":
                    return True
                x = (obj["x0"] + obj["x1"]) / 2
                y = (obj["top"] + obj["bottom"]) / 2
                return not any(x0 <= x <= x1 and top <= y <= bottom
                               for x0, top, x1, bottom in ignored_boxes)

            source = page.filter(outside_blank_tables).extract_text() if ignored_boxes else original_text
            for raw_line in (source or "").splitlines():
                line = normalize_line(raw_line)
                if line:
                    lines.append(line)
            for rows in retained_tables:
                for row in rows:
                    cells = list(filter(None, row))
                    if len(cells) > 1:
                        row_line = " | ".join(cells)
                        if row_line not in lines:
                            lines.append(row_line)
            page_text = "\n".join(lines)
            all_page_texts.append(original_text)
            if lines:
                pages.append({"page": page_number, "text": page_text})

    if is_scanned_pdf(all_page_texts):
        raise ScannedPDFError(
            "PDF-файл является сканом без текстового слоя. "
            "Загрузите документ в формате DOCX или PDF с распознанным текстом."
        )
    return pages


def read_document(file_path):
    path = Path(file_path)
    if not path.is_file():
        raise FileNotFoundError(f"Файл контракта не найден: {path}")
    suffix = path.suffix.lower()
    if suffix == ".docx":
        pages = read_docx(path)
    elif suffix == ".pdf":
        pages = read_pdf(path)
    else:
        raise ValueError(f"Неподдерживаемый формат файла: {suffix}")
    if not pages:
        raise ValueError(f"Не удалось извлечь текст из файла: {path}")
    return pages
