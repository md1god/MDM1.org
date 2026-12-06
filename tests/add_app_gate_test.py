import os, sys, unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
os.environ.pop("APP_JSON", None)
import add_app


class HtmlGate(unittest.TestCase):
    def test_inert_attributes_pass(self):
        self.assertIsNone(add_app.html_problem('<div class="out" id="out" hidden></div>'))
        self.assertIsNone(add_app.html_problem('<select><optgroup label="Units"><option>m</option></optgroup></select>'))

    def test_unsafe_markup_still_rejected(self):
        for body in ('<div onclick="x()"></div>', '<form></form>', '<div srcdoc="x"></div>',
                     '<option label="javascript:alert(1)">a</option>', '<a href="https://example.com">a</a>'):
            self.assertIsNotNone(add_app.html_problem(body), body)

    def test_hidden_is_not_overridden_by_layout_classes(self):
        self.assertIn(".app [hidden]{display:none!important}", add_app.APP_CSS)


if __name__ == "__main__":
    unittest.main()
