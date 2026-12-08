import unittest

from docx import Document

from analyzer_bridge.chunker.splitter import split_into_chunks
from analyzer_bridge.parser.reader import format_docx_table
from analyzer_bridge.verifier.matcher import verify_and_format_risk


QUOTE = "Покупатель оплачивает поставленный товар в течение 90 дней после подписания акта."
CARD = {"category": "payment", "level": "red", "exact_quote": QUOTE}


class DocumentPreparationTests(unittest.TestCase):
    def test_blank_specification_preserves_filled_values(self):
        table = Document().add_table(rows=4, cols=4)
        values = [
            ("№ п/п", "Наименование товара", "Ед. изм.", "Количество"),
            ("1", "2", "3", "4"),
            ("1", "_____", "уп.", ""),
            ("Итого:", "", "", ""),
        ]
        for row, fields in zip(table.rows, values):
            for cell, field in zip(row.cells, fields):
                cell.text = field
        self.assertEqual(format_docx_table(table), "")
        table.cell(2, 3).text = "10"
        self.assertIn("уп. | 10", format_docx_table(table))
        table.cell(2, 3).text = ""
        table.cell(3, 3).text = "0"
        self.assertIn("Итого: | 0", format_docx_table(table))

    def test_blank_application_fields_do_not_remove_contract_terms(self):
        form = "Типовая форма заявки\nНаименование участника: _____ | ИНН: _____\n"
        chunks = split_into_chunks([{"page": 1, "text": form}])
        self.assertEqual(chunks, [])
        chunks = split_into_chunks([{"page": 1, "text": form + "1.1. " + QUOTE}])
        self.assertEqual(chunks[0]["text"], "1.1. " + QUOTE)

    def test_matched_quote_uses_its_point_and_page(self):
        chunks = split_into_chunks([
            {"page": 1, "text": "Вводная часть.\n1. Оплата\nОбщие условия расчётов."},
            {"page": 2, "text": "1.1. " + QUOTE.replace("90 дней", "90\nдней")},
        ])
        self.assertEqual(len(chunks), 1)
        self.assertEqual(chunks[0]["clause"], "Преамбула")
        for quote, page, clause in (
            ("Вводная часть.", 1, "Преамбула"),
            ("Общие условия расчётов.", 1, "1"),
            (QUOTE, 2, "1.1"),
        ):
            with self.subTest(clause=clause):
                risk = verify_and_format_risk({**CARD, "exact_quote": quote}, chunks[0], 1)
                self.assertEqual((risk["pageNumber"], risk["clauseNumber"]), (page, clause))

    def test_long_clause_continuation_keeps_its_page(self):
        first = "1.1. " + "Условия оплаты действуют. " * 34
        chunks = split_into_chunks([{"page": 1, "text": first}, {"page": 2, "text": QUOTE}],
                                   min_chars=100, max_chars=150)
        target = next(chunk for chunk in chunks if QUOTE in chunk["text"])
        risk = verify_and_format_risk(CARD, target, 1)
        self.assertEqual((risk["pageNumber"], risk["clauseNumber"]), (2, "1.1"))


if __name__ == "__main__":
    unittest.main()
