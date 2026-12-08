"""Нарезка текста контракта на смысловые фрагменты по разделам и пунктам без разрыва предложений."""
import re

from ..parser.noise import without_blank_form_fields

MIN_CHUNK_CHARS = 3000
MAX_CHUNK_CHARS = 3500
DEFAULT_SECTION = "Общие положения"
DEFAULT_CLAUSE = "Преамбула"

SECTION_RE = re.compile(
    r"^(?:(?:Раздел|РАЗДЕЛ|Статья|СТАТЬЯ|Глава|ГЛАВА|Приложение|ПРИЛОЖЕНИЕ)"
    r"\s*[№#]?\s*[\dIVXLCDM]+|[IVXLCDM]+\.\s+[А-ЯЁA-Z]).*"
)
SECTION_NUMBER_RE = re.compile(
    r"^(?:раздел|статья|глава)\s*[№#]?\s*([0-9]+|[IVXLCDM]+)(?=[.\s:–—-]|$)",
    re.IGNORECASE,
)
ROMAN_NUMBER_RE = re.compile(r"^([IVXLCDM]+)\.\s+")
CLAUSE_RE = re.compile(r"^(\d+(?:\.\d+)+\.?|\d{1,2}\.)(?:[ \t]+|$)")
SENTENCE_RE = re.compile(
    r"(?<!\bп)(?<!\bг)(?<!\bч)(?<!\bст)(?<!\bул)(?<!\bд)(?<!\bруб)(?<!\bкоп)"
    r"(?<=[.!?])\s+(?=[А-ЯЁA-Z0-9«\"(\[])"
)


def split_long_clause(item, max_chars=MAX_CHUNK_CHARS):
    text = item["text"]
    start = end = 0
    locations = item["locations"]

    def piece(stop):
        nonlocal start
        while start < stop and text[start].isspace():
            start += 1
        active = locations[0]
        offsets = []
        for offset, page, clause in locations:
            if offset <= start:
                active = (offset, page, clause)
            elif offset < stop:
                offsets.append((offset - start, page, clause))
        _, page, clause = active
        fragment = text[start:stop].rstrip()
        start = stop
        return {**item, "page": page, "clause": clause, "text": fragment,
                "locations": [(0, page, clause), *offsets]}

    boundaries = sorted({match.start() for pattern in (re.compile(r"\n+"), SENTENCE_RE)
                         for match in pattern.finditer(text)} | {len(text)})
    for boundary in boundaries:
        if end > start and boundary - start > max_chars:
            yield piece(end)
        end = boundary
    if end > start:
        yield piece(end)


def extract_clauses(pages):
    items = []
    section = DEFAULT_SECTION
    clause = DEFAULT_CLAUSE
    start_page = 1
    lines = []
    locations = []
    length = 0

    def flush():
        nonlocal lines, locations, length
        if not lines:
            return
        text = "\n".join(lines).strip()
        if text:
            items.append({
                "page": start_page,
                "section": section,
                "clause": clause,
                "text": text,
                "locations": locations,
            })
        lines = []
        locations = []
        length = 0

    for page in pages:
        page_number = page["page"]
        for raw_line in without_blank_form_fields(page["text"].splitlines()):
            line = raw_line.strip()
            if not line:
                continue
            if SECTION_RE.match(line) and len(line) < 160:
                flush()
                section = line
                number = SECTION_NUMBER_RE.match(line) or ROMAN_NUMBER_RE.match(line)
                clause = number[1].upper() if number else DEFAULT_CLAUSE
            match = CLAUSE_RE.match(line)
            if match:
                flush()
                clause = match[1].rstrip(".")
            if not lines:
                start_page = page_number
            if not locations or locations[-1][1] != page_number:
                locations.append((length, page_number, clause))
            lines.append(line)
            length += len(line) + 1

    flush()
    return items


def split_into_chunks(pages, min_chars=MIN_CHUNK_CHARS, max_chars=MAX_CHUNK_CHARS):
    items = []
    for item in extract_clauses(pages):
        if len(item["text"]) > max_chars:
            items.extend(split_long_clause(item, max_chars))
        else:
            items.append(item)

    chunks = []
    buffer = []
    locations = []
    length = 0
    chunk_page = 1
    chunk_section = DEFAULT_SECTION
    chunk_clause = DEFAULT_CLAUSE

    def flush():
        nonlocal buffer, locations, length
        if not buffer:
            return
        text = "\n".join(buffer).strip()
        if (
            len(text) < min_chars
            and chunks
            and chunks[-1]["section"] == chunk_section
            and len(chunks[-1]["text"]) + len(text) + 1 <= max_chars
        ):
            offset = len(chunks[-1]["text"]) + 1
            chunks[-1]["locations"].extend((offset + pos, page, clause) for pos, page, clause in locations)
            chunks[-1]["text"] += "\n" + text
        else:
            chunks.append({
                "page": chunk_page,
                "section": chunk_section,
                "clause": chunk_clause,
                "text": text,
                "locations": locations,
            })
        buffer = []
        locations = []
        length = 0

    for item in items:
        item_len = len(item["text"])
        if buffer and item["section"] != chunk_section and length >= min_chars:
            flush()
        if buffer and length + item_len + 1 > max_chars:
            flush()
        if not buffer:
            chunk_page = item["page"]
            chunk_section = item["section"]
            chunk_clause = item["clause"]
        locations.extend((length + pos, page, clause) for pos, page, clause in item["locations"])
        buffer.append(item["text"])
        length += item_len + 1
        if length >= min_chars:
            flush()

    flush()
    return chunks