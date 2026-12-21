import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import add_app  # noqa: E402

os.environ["ADD_APP_DEFER_LOG"] = "0"   # tests must not write deferrals into the repo


def base_spec(**over):
    spec = {
        "slug": "sample-tool-x",
        "title": "أداة تجريبية لتنظيم المهام اليومية",
        "h1": "منظم المهام اليومية",
        "description": "أداة بسيطة لتنظيم مهامك اليومية داخل متصفحك بدون حساب وبدون إرسال بيانات.",
        "body_html": (
            "<p>هذه الأداة تساعدك على كتابة مهام اليوم واحدة تلو الأخرى ثم عرضها مرتبة في مكان واحد "
            "واضح أمامك، حتى تعرف ما أنجزته وما بقي عليك فعله خلال اليوم دون الحاجة إلى حساب أو تسجيل. "
            "كل شيء يحدث داخل صفحة المتصفح نفسها ولا يغادر جهازك أبدًا أثناء الاستخدام اليومي المعتاد. "
            "أضِف المهمة في الخانة المخصصة ثم اضغط الزر، وستظهر مرتبة في قائمة النتائج أسفل الصفحة مباشرة. "
            "يمكنك تكرار الإضافة عدة مرات لبناء قائمة يومك كاملة، ثم مراجعة القائمة قبل إنهاء اليوم وترتيب أولوياتك بهدوء ووضوح تام.</p>"
            '<label for="t">المهمة</label><input id="t" type="text">'
            '<label for="p">الأولوية</label><select id="p"><option>عادي</option><option>مهم</option></select>'
            '<button id="b" type="button">أضف المهمة</button>'
            '<div class="out" id="out"></div>'
        ),
        "css": "",
        "script_js": "document.getElementById('b').addEventListener('click',function(){var v=document.getElementById('t').value;document.getElementById('out').textContent=v;});",
        "faq": [
            {"q": "هل تحتاج حسابًا؟", "a": "لا، تعمل الأداة مباشرة في المتصفح بدون حساب."},
            {"q": "أين تذهب بياناتي؟", "a": "تبقى على جهازك أثناء الجلسة ولا تُرسل إلى أي خادم."},
            {"q": "هل تعمل على الهاتف؟", "a": "نعم، الواجهة متجاوبة مع شاشات الهاتف والحاسوب."},
        ],
        "originality_statement": "بناء أصلي كامل من الصفر لهذه الأداة التجريبية؛ لم يُنسخ أي كود أو نص أو تصميم من أي مصدر خارجي.",
    }
    spec.update(over)
    return spec


def rejected(spec):
    try:
        add_app.validate(spec, {"some-other-app"})
    except SystemExit:
        return True
    return False


class AddAppGatesTest(unittest.TestCase):
    def test_base_spec_passes(self):
        self.assertFalse(rejected(base_spec()))

    def test_literal_double_backslash_n_is_rejected(self):
        bad = base_spec(script_js="var s=['a','b'].join('\\\\n');document.getElementById('out').textContent=s;")
        self.assertTrue(rejected(bad))

    def test_real_line_break_escape_passes(self):
        ok = base_spec(script_js="var s=['a','b'].join('\\n');document.getElementById('out').textContent=s;")
        self.assertFalse(rejected(ok))

    def test_innerhtml_with_user_value_is_rejected(self):
        bad = base_spec(script_js="document.getElementById('out').innerHTML=document.getElementById('t').value;")
        self.assertTrue(rejected(bad))

    def test_innerhtml_user_text_is_rejected_even_with_an_escape_helper(self):
        bad = base_spec(script_js="function esc(x){return x;} document.getElementById('out').innerHTML='<b>'+esc(document.getElementById('t').value)+'</b>';")
        self.assertTrue(rejected(bad))

    def test_innerhtml_static_literals_and_clearing_pass(self):
        ok = base_spec(script_js="document.getElementById('out').innerHTML='<b>جاهز</b>';")
        self.assertFalse(rejected(ok))
        ok2 = base_spec(script_js="document.getElementById('out').innerHTML='';")
        self.assertFalse(rejected(ok2))

    def test_fewer_than_three_interactive_elements_are_rejected(self):
        thin = base_spec(body_html=(
            "<p>" + "نص عربي كافٍ لشرح الأداة والغرض منها دون أي ادعاء أو إحصائية. " * 8 + "</p>"
            '<input id="t" type="text"><button id="b" type="button">أضف</button>'))
        self.assertTrue(rejected(thin))

    def test_safe_data_attributes_are_allowed(self):
        ok = base_spec(script_js="var e=document.getElementById('out');e.setAttribute('data-state','ready');")
        self.assertFalse(rejected(ok))

    def test_dangerous_setattribute_names_remain_blocked(self):
        for attr in ("onclick", "src", "srcdoc", "formaction", "action", "data"):
            with self.subTest(attr=attr):
                bad = base_spec(script_js="document.getElementById('out').setAttribute('" + attr + "','x');")
                self.assertTrue(rejected(bad))
    def test_storage_apis_are_rejected(self):
        bad = base_spec(script_js="localStorage.setItem('draft','1');")
        self.assertTrue(rejected(bad))

    def test_rejections_are_deferred_to_shift_docs(self):
        tmp = Path(tempfile.mkdtemp()) / "deferred-apps.md"
        old = os.environ.get("ADD_APP_DEFER_FILE")
        os.environ["ADD_APP_DEFER_LOG"] = "1"
        os.environ["ADD_APP_DEFER_FILE"] = str(tmp)
        try:
            self.assertTrue(rejected(base_spec(script_js="localStorage.setItem('draft','1');")))
            text = tmp.read_text(encoding="utf-8")
            self.assertIn("sample-tool-x", text)
            self.assertIn("storage APIs are not allowed", text)
        finally:
            if old is None:
                os.environ.pop("ADD_APP_DEFER_FILE", None)
            else:
                os.environ["ADD_APP_DEFER_FILE"] = old
            os.environ["ADD_APP_DEFER_LOG"] = "0"

    def test_sensitive_topic_needs_disclaimer(self):
        body = base_spec()["body_html"].replace("مهام اليوم", "زيارات الطبيب اليومية ومواعيد المريض")
        self.assertTrue(rejected(base_spec(body_html=body)))
        with_disc = body + "<p>تنبيه: هذه الأداة للتدوين فقط، ولا يغني عن المختص، ولا تُحفظ بيانات أو تُرسل إلى أي مكان.</p>"
        self.assertFalse(rejected(base_spec(body_html=with_disc)))

    def test_statistic_without_source_is_rejected(self):
        body = base_spec()["body_html"] + "<p>توفر هذه الطريقة 30% من وقتك اليومي بشكل ملحوظ.</p>"
        self.assertTrue(rejected(base_spec(body_html=body)))
        with_src = body + "<p>المصدر: https://example.com/study/results</p>"
        self.assertFalse(rejected(base_spec(body_html=with_src)))

    def test_superlative_without_source_is_rejected(self):
        body = base_spec()["body_html"] + "<p>إنها الأفضل في تنظيم يومك كله.</p>"
        self.assertTrue(rejected(base_spec(body_html=body)))

    def test_missing_originality_statement_is_rejected(self):
        spec = base_spec()
        del spec["originality_statement"]
        self.assertTrue(rejected(spec))

    def test_repo_source_needs_open_license(self):
        bad = base_spec(source_kind="repo", source_url="https://github.com/someone/tool", source_license="proprietary")
        self.assertTrue(rejected(bad))
        ok = base_spec(source_kind="repo", source_url="https://github.com/someone/tool", source_license="MIT")
        self.assertFalse(rejected(ok))

    def test_product_study_with_statement_passes(self):
        ok = base_spec(source_kind="product", source_url="https://example.com/product",
                       source_license="proprietary",
                       originality_statement="Original clean-room build from a behavior spec only; no code, text, UI or assets were copied from the studied product page.")
        self.assertFalse(rejected(ok))

    def test_literal_backslash_n_is_auto_repaired_before_the_gate(self):
        import trend_pages as T
        fixed = T.repair_literal_newlines("a.split('\\\\n'); b.join(\"\\\\n\")")
        self.assertNotIn("\\\\n", fixed)
        self.assertIn("split('\\n')", fixed)
        self.assertIn('join("\\n")', fixed)


if __name__ == "__main__":
    unittest.main()
