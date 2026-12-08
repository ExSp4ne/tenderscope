import unittest
from unittest.mock import MagicMock, patch

from analyzer_bridge.parser.reader import ScannedPDFError, is_scanned_pdf, read_pdf


class FakePage:
    def __init__(self, text):
        self._text = text

    def extract_text(self):
        return self._text

    def extract_tables(self):
        return []

    def find_tables(self):
        return []


class TestScanPDFDetector(unittest.TestCase):
    def test_empty_pdf_detected_as_scan(self):
        self.assertTrue(is_scanned_pdf([]))
        self.assertTrue(is_scanned_pdf(["", "", ""]))

    def test_scan_with_page_numbers_detected(self):
        self.assertTrue(is_scanned_pdf(["Стр. 1", "Стр. 2", "   ---   ", ""]))

    def test_mostly_empty_pdf_with_text_cover_detected(self):
        cover = "Договор поставки оборудования № 123 от 01.12.2026 между Заказчиком и Поставщиком"
        self.assertTrue(is_scanned_pdf([cover, "", "", "", ""]))

    def test_normal_text_pdf_passes(self):
        page1 = "1. Предмет договора. Поставщик обязуется поставить товар надлежащего качества в срок до 15 дней."
        page2 = "2. Порядок оплаты. Оплата производится в течение 7 рабочих дней после подписания УПД."
        self.assertFalse(is_scanned_pdf([page1, page2]))

    def test_read_pdf_raises_scanned_error(self):
        fake_pdf = MagicMock()
        fake_pdf.__enter__.return_value = fake_pdf
        fake_pdf.pages = [FakePage("Стр. 1"), FakePage(""), FakePage("")]

        with patch("analyzer_bridge.parser.reader.pdfplumber.open", return_value=fake_pdf):
            with self.assertRaises(ScannedPDFError):
                read_pdf("dummy_scan.pdf")


if __name__ == "__main__":
    unittest.main()
