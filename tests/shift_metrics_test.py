import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import shift_metrics as M


DOC = """# الأهداف

آخر تحديث: 2026-12-01 · الأسبوع: قديم

## السجل

| التاريخ | المناوبة | ما حدث | ما نجح | ما فشل / التالي |
| --- | --- | --- | --- | --- |
| 2026-12-01 | scout | قديم 1 | شيء | شيء |
| 2026-12-02 | scout | قديم 2 | شيء | شيء |

## التالي
"""


class ShiftMetricsTest(unittest.TestCase):
    def test_appends_one_row_after_the_header(self):
        text, row = M.update(DOC, "game", "PR تطبيق جديد", url="https://github.com/md1god/MDM1.org/pull/9",
                             report="بنيت لعبة كلمات.\nما لم أتحقق منه: الهاتف.",
                             today="2026-12-16")
        self.assertIn("آخر تحديث: 2026-12-16", text)
        self.assertIn(row, text)
        lines = text.splitlines()
        i = lines.index(M.HEADER) + 2
        self.assertTrue(lines[i].startswith("| 2026-12-16 | game |"))
        self.assertIn("بنيت لعبة كلمات", lines[i])
        self.assertIn("pull/9", lines[i])
        self.assertIn("2026-12-01 | scout | قديم 1", text)

    def test_keeps_only_the_last_seven_rows(self):
        doc = DOC
        for n in range(9):
            doc, _ = M.update(doc, "tool", "new row %d" % n, today="2026-12-%02d" % (10 + n))
        lines = [l for l in doc.splitlines() if l.startswith("| 2026-")]
        self.assertEqual(len(lines), 7)
        self.assertTrue(lines[0].startswith("| 2026-12-18 | tool |"))
        self.assertIn("new row 8", lines[0])
        self.assertIn("new row 2", lines[-1])

    def test_pipes_and_newlines_cannot_break_the_table(self):
        text, row = M.update(DOC, "scout", "a | b\nc", report="", today="2026-12-16")
        self.assertNotIn("a | b", row)
        self.assertIn("a / b c", row)
        self.assertEqual(row.count("|"), 6)

    def test_a_document_without_the_table_is_untouched(self):
        text, row = M.update("# no table\n", "game", "x", today="2026-12-16")
        self.assertEqual(row, "")
        self.assertEqual(text, "# no table\n")

    def test_first_line_skips_headings_and_blank_lines(self):
        self.assertEqual(M.first_line("\n# عنوان\n\nنص التقرير"), "عنوان")
        self.assertEqual(M.first_line(""), "")


if __name__ == "__main__":
    unittest.main()
