from concurrent.futures import ThreadPoolExecutor
import json
import logging
import os
import re
from time import perf_counter

from .client import FIELDS, PROMPT_PATH, query_model, unique_keys

LOGGER = logging.getLogger(__name__)
CATEGORIES = {"payment", "fines", "licenses", "delivery", "termination"}
RETRY_NOTE = "\nВерни только чистый JSON: один объект по указанной схеме, без Markdown и пояснений."
JSON_FENCE = re.compile(r"```(?:json)?[ \t]*\r?\n(.*?)\r?\n[ \t]*```", re.IGNORECASE | re.DOTALL)
TECH_FIELD = re.compile(
    r"[\W\d_]+|(?:стр(?:аница|ан\.)?\.?|лист)\s*\d+(?:\s*(?:из|/)\s*\d+)?|"
    r"(?:(?:государственный )?(?:контракт|договор)|приложение)\s*№\s*[\w/-]+|"
    r"(?:банковские реквизиты|реквизиты и подписи сторон|подписи сторон|м\.\s*п\.)\s*:?|"
    r"(?:инн|кпп|бик|огрн|[рк]/с)\s*[:№]?\s*[\d _-]+|"
    r"(?:заказчик|исполнитель|поставщик|подрядчик|директор|подпись)\s*:?[\s_/.]*|"
    r"[_/\s]+[А-ЯЁ][а-яё-]+\s+[А-ЯЁ]\.\s*[А-ЯЁ]\.[/\s]*",
    re.IGNORECASE,
)
SIGNATURE_LABEL = re.compile(
    r"\((?:должность|подпись(?:, фамилия и инициалы)?|при наличии печати)\)|"
    r"\b[Мм]\.\s*[Пп]\.|\b20__\s*г\.|/[А-ЯЁ]\.\s*[А-ЯЁ]\.\s*[А-ЯЁ][а-яё-]+/|"
    r"\b(?:[Дд]иректор|[Рр]уководитель)(?:\s+[А-ЯЁ][А-Яа-яЁё-]+){0,4}(?=\s*_{2,})|"
    r"(?<=_)\s*(?:края|области|филиала)\b"
)
FINE_CAP = re.compile(
    r"общая сумма начисленных штрафов за (?:неисполнение или )?ненадлежащее "
    r"исполнение (?:поставщиком|заказчиком) обязательств, предусмотренных "
    r"контрактом, не может превышать цену контракта\."
)
FIXED_FINE_SCALE = (
    r"1 ?000 рублей, если цена контракта не превышает 3 млн\.? рублей(?: \(включительно\))?; "
    r"5 ?000 рублей, если цена контракта составляет от 3 млн\.? рублей до 50 млн\.? рублей \(включительно\); "
    r"10 ?000 рублей, если цена контракта составляет от 50 млн\.? рублей до 100 млн\.? рублей \(включительно\); "
    r"100 ?000 рублей, если цена контракта превышает 100 млн\.? рублей\."
)
FIXED_FINE_SECTION = re.compile(
    r"(?:за каждый факт (?:неисполнения или )?ненадлежащего исполнения поставщиком "
    r"обязательства, предусмотренного контрактом, которое не имеет стоимостного "
    r"выражения, поставщик уплачивает заказчику штраф\. )?"
    r"(?:размер штрафа определяется в соответствии с правилами\s*\*+ и составляет "
    r"_+ \(_+\) рублей\. _+ )?\*+\s*размер штрафа устанавливается в соответствии "
    r"с пунктом (?:6|9) правил: " + FIXED_FINE_SCALE
)


def should_analyze(text):
    if not isinstance(text, str) or len(text.strip()) < 60:
        return False
    if "__" in text:
        text = SIGNATURE_LABEL.sub(" ", text)
    fields = (field.strip() for field in re.split(r"[\n|;]", text))
    return any(field and not TECH_FIELD.fullmatch(field) for field in fields)


def parse_card(raw):
    if isinstance(raw, str) and (fenced := JSON_FENCE.fullmatch(raw.strip())):
        raw = fenced[1]
    card = json.loads(raw, object_pairs_hook=unique_keys)
    if not isinstance(card, dict) or card.keys() != FIELDS:
        raise ValueError("Expected one risk object with six fields")
    for field, value in card.items():
        if not isinstance(value, str):
            raise ValueError(f"Non-string risk field: {field}")
        if card["level"] != "green" and not value.strip():
            raise ValueError(f"Empty risk field: {field}")
    if card["category"] not in CATEGORIES or card["level"] not in {"green", "red", "yellow"}:
        raise ValueError("Unknown category or level")
    return card


def restore_quote(quote: str, fragment: str) -> str:
    if quote in fragment:
        return quote
    parts = re.split(r"(\s+|[-–—−])", quote.strip())
    pattern = "".join(
        r"\s+" if part.isspace() else "[-–—−]" if part in {"-", "–", "—", "−"} else re.escape(part)
        for part in parts
    )
    match = re.search(pattern, fragment)
    return match[0] if match else quote


def is_standard_fine(quote: str, fragment: str) -> bool:
    if quote not in fragment:
        return False
    quote = re.sub(r"^\d+(?:\.\d+)*\.\s+", "", " ".join(quote.lower().split()))
    if FINE_CAP.fullmatch(quote):
        return True
    source = " ".join(fragment.lower().split())
    return any(quote in section[0] for section in FIXED_FINE_SECTION.finditer(source))


def _analyze_one(prompt: str, law: str, index: int, chunk: dict) -> tuple[int, str, str, float, dict | None]:
    started = perf_counter()
    outcome = "error"
    detail = "пропущен после двух невалидных ответов"
    result_card = None
    for attempt in range(2):
        try:
            card = parse_card(query_model(prompt + (RETRY_NOTE if attempt else ""), law, chunk["text"]))
        except (ValueError, TypeError, KeyError, IndexError) as error:
            LOGGER.warning(
                "Chunk %s (page %s): %s: %s",
                index,
                chunk.get("page"),
                "skipping" if attempt else "retrying",
                error,
            )
            continue
        outcome = card["level"]
        detail = f"{outcome}/{card['category']}" if outcome != "green" else "green, риск не выявлен"
        if outcome != "green":
            card["exact_quote"] = restore_quote(card["exact_quote"], chunk["text"])
            if law == "44-ФЗ" and card["category"] == "fines" and is_standard_fine(
                card["exact_quote"], chunk["text"]
            ):
                outcome = "green"
                detail = "green, цитата подтверждает типовое условие о штрафах"
            else:
                location = {key: chunk[key] for key in ("page", "section", "clause") if key in chunk}
                result_card = {**card, **location, "chunk_index": index}
        break
    return index, outcome, detail, perf_counter() - started, result_card


def _concurrency() -> int:
    try:
        return max(1, int(os.getenv("RISK_CONCURRENCY", "1")))
    except ValueError:
        return 1


def analyze_chunks(chunks: list[dict], law: str) -> list[dict]:
    prompt = PROMPT_PATH.read_text(encoding="utf-8")
    risks = []
    eligible = [(index, chunk) for index, chunk in enumerate(chunks) if should_analyze(chunk.get("text"))]
    LOGGER.info(
        "К анализу: %s из %s чанков, отсеяно фильтром: %s",
        len(eligible),
        len(chunks),
        len(chunks) - len(eligible),
    )
    counts = {"red": 0, "yellow": 0, "green": 0, "error": 0}
    workers = _concurrency()

    if workers == 1 or len(eligible) <= 1:
        results = (_analyze_one(prompt, law, index, chunk) for index, chunk in eligible)
        for position, (index, outcome, detail, elapsed, result_card) in enumerate(results, start=1):
            if result_card is not None:
                risks.append(result_card)
            counts[outcome] += 1
            LOGGER.info(
                "[%s/%s] чанк %s, стр. %s: %s (%.1f с) | red=%s yellow=%s green=%s errors=%s",
                position,
                len(eligible),
                index + 1,
                chunks[index].get("page", "–"),
                detail,
                elapsed,
                counts["red"],
                counts["yellow"],
                counts["green"],
                counts["error"],
            )
        return risks

    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [pool.submit(_analyze_one, prompt, law, index, chunk) for index, chunk in eligible]
        for position, future in enumerate(futures, start=1):
            index, outcome, detail, elapsed, result_card = future.result()
            if result_card is not None:
                risks.append(result_card)
            counts[outcome] += 1
            LOGGER.info(
                "[%s/%s] чанк %s, стр. %s: %s (%.1f с) | red=%s yellow=%s green=%s errors=%s",
                position,
                len(eligible),
                index + 1,
                chunks[index].get("page", "–"),
                detail,
                elapsed,
                counts["red"],
                counts["yellow"],
                counts["green"],
                counts["error"],
            )
    return risks