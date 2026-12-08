import re


SPEC_NAME = re.compile(r"(?:торговое\s+)?наименование\b", re.IGNORECASE)
SPEC_QUANTITY = re.compile(r"кол(?:ичество|[.-]?\s*во|\.)\b|кол\.$", re.IGNORECASE)
SPEC_HEADER = re.compile(
    r"№\s*(?:п\s*/?\s*п)?|(?:торговое\s+)?наименование\b.{0,185}|"
    r"(?:ед\.?\s*изм(?:ерения)?\.?|единица\s+измерения|количество\b|кол-?во\b|кол\.).{0,35}|"
    r"(?:цена|сумма|(?:общая\s+)?стоимость)\b.{0,105}|"
    r"(?:производитель|страна происхождения|заводской номер|маркировка)\b.{0,45}",
    re.IGNORECASE,
)
BLANK = re.compile(r"[\s_…./–—-]*")
TOTAL_LABEL = re.compile(r"(?:всего|итого)\s*:?", re.IGNORECASE)
UNIT = re.compile(r"(?:шт|уп|компл|кг|г|л|м|м2|м3|м²|м³)\.?", re.IGNORECASE)
FORM_TITLE = re.compile(r"(?:типовая\s+)?форма\s+заявки(?:\s+на\s+участие\s+в\s+закупке)?[:.]?", re.IGNORECASE)
FORM_FIELD = re.compile(
    r"(?:наименование участника|юридический адрес|почтовый адрес|инн|кпп|огрн|"
    r"контактное лицо|телефон|адрес электронной почты|дата|подпись)"
    r"\s*:?\s*[_…–—.-]{2,}",
    re.IGNORECASE,
)


def is_blank_specification(rows):
    if not rows:
        return False
    header, *body = rows
    fields = [cell for cell in header if cell]
    if not (
        any(SPEC_NAME.match(cell) for cell in fields)
        and any(SPEC_QUANTITY.match(cell) for cell in fields)
        and all(SPEC_HEADER.fullmatch(cell) for cell in fields)
    ):
        return False

    numbered_rows = header[0].startswith("№")
    for index, row in enumerate(body):
        if index == 0 and [cell for cell in row if cell] == [str(i) for i in range(1, len(header) + 1)]:
            continue
        if index == len(body) - 1 and all(BLANK.fullmatch(cell) or TOTAL_LABEL.fullmatch(cell) for cell in row):
            continue
        for column, cell in enumerate(row):
            if BLANK.fullmatch(cell):
                continue
            if numbered_rows and column == 0 and re.fullmatch(r"\d+\.?", cell):
                continue
            if column < len(header) and header[column].lower().startswith("ед") and UNIT.fullmatch(cell):
                continue
            return False
    return True


def without_blank_form_fields(lines):
    index = 0
    while index < len(lines):
        line = lines[index]
        index += 1
        if FORM_TITLE.fullmatch(line.strip()):
            start = index
            while index < len(lines):
                fields = [field.strip() for field in lines[index].split("|") if field.strip()]
                if not fields or not all(FORM_FIELD.fullmatch(field) for field in fields):
                    break
                index += 1
            if index > start:
                continue
        yield line
