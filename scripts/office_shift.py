#!/usr/bin/env python3
"""Background employee shift (runs in GitHub Actions, so it works while the app and the phone are closed).

Each run the "research team" writes ONE opportunity study for a real mdm1.org product (facts read from the page itself):
who would pay, how to package it as a paid service, what to price, risks, and the first concrete step.
Studies are written to data/office-shift.json; the Office app shows them, notifies, and files each as an approval.
Nothing is invented: if the model fails, nothing is written. No secret is printed or stored.
"""
import datetime as dt
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import daily_promo as dp  # noqa: E402

OUT = ROOT / "data" / "office-shift.json"
KEEP = 40
REQUIRED = ["buyers", "package", "price_note", "risks", "first_step"]

PROMPT = """أنت فريق بحث وتحليل فرص لشركة صغيرة تبيع خدمات حول منتجات موقع mdm1.org. اكتب دراسة فرصة موجزة لهذا المنتج الحقيقي بالمعلومات الواردة فقط:

المنتج: {title}
الوصف: {description}
عناوين الصفحة: {headings}
الرابط: {url}

القواعد: لا تخترع أرقام مبيعات أو أسعار سوق أو عملاء أو إحصاءات. حيث لا تعرف قل «يُتحقق منه». السعر اقتراح مبني على الجهد (ساعات الإعداد والتدريب) وليس وعداً بربح. لا تتجاوز 60 كلمة للحقل.
أعد JSON فقط:
{{"buyers":"من هم الأنشطة/الأشخاص المرجّح أن يحتاجوه ولماذا","package":"كيف يُباع كخدمة: إعداد مخصص + تركيب + تدريب + دعم","price_note":"كيف يُحدَّد السعر (ساعات × أجر مناسب) وما الذي يجب التحقق منه في سوق العميل","risks":"المخاطر والأشياء غير المؤكدة","first_step":"أول خطوة عملية اليوم لإيجاد أول عميل"}}
"""


def valid(o):
    return isinstance(o, dict) and all(isinstance(o.get(k), str) and len(o[k].strip()) >= 15 for k in REQUIRED)


def main():
    data = {"updated": None, "items": []}
    if OUT.exists():
        try:
            data = json.loads(OUT.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            pass
    items = data.get("items") or []
    try:
        age = dt.datetime.now(dt.timezone.utc) - dt.datetime.fromisoformat(data.get("updated"))
        if age < dt.timedelta(hours=float(os.environ.get("MIN_HOURS") or 0)):
            print("recent study exists, nothing to do")
            return 0
    except (TypeError, ValueError):
        pass
    facts = dp.pick_product(items, dp.today())
    if not facts:
        print("::error::no product page found")
        return 1
    try:
        import llm
        obj = llm.chat_json(PROMPT.format(title=facts["title"], description=facts["description"], headings=" | ".join(facts["headings"]) or "—", url=facts["url"]), max_tokens=1800, temperature=0.5)
    except Exception as e:  # noqa: BLE001
        print("::error::llm failed:", type(e).__name__)
        return 1
    if not valid(obj):
        print("::error::no usable model reply, nothing written")
        return 1
    now = dt.datetime.now(dt.timezone.utc)
    item = {"id": now.strftime("%Y%m%d%H%M"), "at": now.isoformat(timespec="seconds"), "url": facts["url"], "title": facts["title"]}
    item.update({k: obj[k].strip() for k in REQUIRED})
    items.append(item)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"updated": item["at"], "items": items[-KEEP:]}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("study written:", facts["title"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
