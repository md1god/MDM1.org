#!/usr/bin/env python3
"""MDM1 Academy course generator (free models only, via scripts/llm.py).

Takes the next topics from scripts/academy_backlog.json that do not exist yet, asks the free LLM chain for a full course in five small
steps (outline, one call per level, quiz), validates it against the same rules the Academy build tests enforce, and writes
data/academy/academy-gen-<course id>.json. A course that fails validation is dropped, never published half-made.

  python3 scripts/academy_gen.py --count 2          # generate up to 2 new courses
  python3 scripts/academy_gen.py --selftest         # offline check of the pipeline with a stub model (no network)

The build (scripts/build-academy.js) and its tests run afterwards in the workflow; a course only reaches main if they pass.
Generated text is AI-written and unreviewed: every course carries the tag 'مولّد بالذكاء الاصطناعي'.
"""
import argparse, glob, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
DATA = os.path.join(ROOT, "data", "academy")
LEVELS = [("beginner", "المستوى الأول"), ("intermediate", "المستوى الثاني"), ("advanced", "المستوى الثالث")]
AI_TAG = "مولّد بالذكاء الاصطناعي"
LEAK = [r"\blet me\b", r"\blet's\b", r"<\/?think>", r"\bI'll\b", r"\bas an ai\b", r"\bTODO\b", r"lorem ipsum", r"undefined", r"\bnull\b", r"\[object", r"```"]
SAFETY = ("قواعد صارمة: لا تعطِ جرعات أدوية ولا تشخيصًا طبيًا ولا نصيحة استثمارية أو قانونية شخصية؛ اشرح مفاهيم عامة ونبّه إلى استشارة مختص في الحالات الخاصة. "
          "لا تخترع إحصاءات أو أسماء دراسات أو روابط. لا تستخدم Markdown ولا HTML ولا علامات النجمة. اكتب بالعربية الفصحى المبسطة.")


def existing_ids():
    ids = set()
    for f in glob.glob(os.path.join(DATA, "*.json")):
        try:
            for t in json.load(open(f, encoding="utf-8")).get("tracks", []):
                for c in t.get("courses", []):
                    ids.add(c["id"])
        except Exception:
            pass
    return ids


def track_ids():
    out = set()
    for f in glob.glob(os.path.join(DATA, "*.json")):
        try:
            out |= {t["id"] for t in json.load(open(f, encoding="utf-8")).get("tracks", [])}
        except Exception:
            pass
    return out


def arabic_ratio(s):
    letters = [c for c in s if c.isalpha()]
    return (sum("؀" <= c <= "ۿ" for c in letters) / len(letters)) if letters else 0


def clean(s):
    s = re.sub(r"[*#`_]{1,}", "", str(s or ""))
    return re.sub(r"\s+", " ", s).strip()


def bad_text(s):
    return any(re.search(p, s, re.I) for p in LEAK)


def fix_lesson(l):
    if not isinstance(l, dict): return None
    body = l.get("body")
    if isinstance(body, str): body = [p for p in re.split(r"\n+", body) if p.strip()]
    if not isinstance(body, list): return None
    body = [clean(p) for p in body if clean(p)]
    bullets = [clean(b) for b in (l.get("bullets") or []) if clean(b)][:6]
    out = {"title": clean(l.get("title")), "body": body}
    if bullets: out["bullets"] = bullets
    ex = clean(l.get("exercise"))
    if ex: out["exercise"] = ex
    return out


def check_lesson(l):
    if not l or len(l["title"]) < 4 or len(l["title"]) > 90: return "bad lesson title"
    if len(l["body"]) < 2 or sum(len(p) for p in l["body"]) < 350: return "lesson body too short: " + l["title"]
    if sum(len(p) for p in l["body"]) > 3000: return "lesson body too long: " + l["title"]
    if not l.get("exercise"): return "lesson without exercise: " + l["title"]
    txt = " ".join(l["body"] + l.get("bullets", []) + [l["title"], l["exercise"]])
    if bad_text(txt) or arabic_ratio(txt) < 0.6: return "leaked text or not Arabic: " + l["title"]
    return None


def check_quiz(q):
    if not isinstance(q, dict): return "bad quiz item"
    opts = [clean(o) for o in q.get("options", [])]
    if len(opts) != 4 or len(set(opts)) != 4: return "quiz options must be 4 distinct"
    if not isinstance(q.get("answer"), int) or not 0 <= q["answer"] < 4: return "quiz answer out of range"
    if len(clean(q.get("q"))) < 8 or len(clean(q.get("why"))) < 8: return "quiz text too short"
    if bad_text(" ".join(opts + [q["q"], q["why"]])): return "quiz leaked text"
    return None


def ask(chat_json, prompt, tokens=5000):
    return chat_json(prompt, max_tokens=tokens, temperature=0.4)


def generate(item, chat_json, aud_default):
    title = item["title"]
    base = f"أنت مصمم مناهج تعليمية. موضوع الكورس: «{title}». الجمهور: مبتدئون عرب من غير تخصص. {SAFETY} أجب بـ JSON صالح فقط دون أي نص خارجه."
    o = ask(chat_json, base + ' أعطِ مخطط الكورس بهذا الشكل: {"summary":"جملتان توضحان ما سيتعلمه الطالب","outcomes":["5 مخرجات تعلم قابلة للقياس"],'
                          '"modules":[{"title":"عنوان قصير للمستوى","lessons":["عنوان درس","عنوان درس"]}]} مع 3 وحدات بالضبط (مبتدئ ثم متوسط ثم متقدم قليلًا) وفي كل وحدة درسان بالضبط، '
                          'وتدرّج عملي من الأساسيات إلى مشروع صغير في الوحدة الأخيرة.', 2000)
    if not isinstance(o, dict): return None, "no outline"
    mods = o.get("modules")
    outcomes = [clean(x) for x in o.get("outcomes", []) if clean(x)][:6]
    summary = clean(o.get("summary"))
    if not (isinstance(mods, list) and len(mods) == 3 and all(isinstance(m, dict) and len(m.get("lessons", [])) == 2 for m in mods)): return None, "bad outline shape"
    if len(summary) < 40 or len(outcomes) < 3: return None, "outline too thin"
    built = []
    for i, m in enumerate(mods):
        lt = [clean(x if isinstance(x, str) else (x or {}).get("title")) for x in m["lessons"]]
        p = base + (f' اكتب دروس الوحدة «{clean(m.get("title"))}» من كورس «{title}» (مستوى {LEVELS[i][0]}). الدروس: 1) {lt[0]} 2) {lt[1]}. '
                    'الشكل: {"lessons":[{"title":"...","body":["فقرة 120 كلمة تقريبًا","فقرة ثانية"],"bullets":["3 إلى 4 نقاط قصيرة"],"exercise":"تمرين عملي واضح يُنفَّذ في 10 إلى 20 دقيقة"}]}. '
                    'اكتب شرحًا دقيقًا بأمثلة من الحياة اليومية، وإن لم تكن متأكدًا من معلومة فاتركها.')
        r = ask(chat_json, p, 5000)
        ls = [fix_lesson(x) for x in (r or {}).get("lessons", [])] if isinstance(r, dict) else []
        if len(ls) != 2: return None, f"module {i+1}: expected 2 lessons"
        for l in ls:
            e = check_lesson(l)
            if e: return None, f"module {i+1}: {e}"
        built.append({"title": f"{LEVELS[i][1]}: {clean(m.get('title'))}", "level": LEVELS[i][0], "lessons": ls})
    lessons_txt = "؛ ".join(l["title"] for m in built for l in m["lessons"])
    q = ask(chat_json, base + f' اكتب 6 أسئلة اختيار من متعدد لاختبار ختامي في كورس «{title}» تغطي الدروس: {lessons_txt}. الشكل: {{"quiz":[{{"q":"...","options":["أ","ب","ج","د"],"answer":0,"why":"شرح قصير للإجابة الصحيحة"}}]}} مع 4 خيارات مختلفة لكل سؤال و answer رقم الإجابة الصحيحة من 0 إلى 3 وتنويع مواضع الإجابة الصحيحة.', 3500)
    quiz = [] if not isinstance(q, dict) else q.get("quiz", [])
    quiz = [{"q": clean(x.get("q")), "options": [clean(o2) for o2 in x.get("options", [])], "answer": x.get("answer"), "why": clean(x.get("why"))} for x in quiz if isinstance(x, dict)]
    for x in quiz:
        e = check_quiz(x)
        if e: return None, e
    if len(quiz) < 5: return None, "too few quiz questions"
    if len({x["answer"] for x in quiz}) < 2: return None, "quiz answers not varied"
    course = {"id": item["id"], "title": title, "summary": summary, "level": "beginner", "hours": 4, "audiences": item.get("audiences") or aud_default,
              "tags": (item.get("tags") or []) + [AI_TAG], "outcomes": outcomes, "modules": built, "quiz": quiz}
    return course, None


def write_course(item, course):
    path = os.path.join(DATA, f"academy-gen-{item['id']}.json")
    data = {"tracks": [{"id": item["track"], "title": item["track"], "icon": "📘", "summary": item["track"], "courses": [course]}]}
    json.dump(data, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    return path


def stub_chat_json(prompt, max_tokens=0, temperature=0):
    """Offline stand-in used by --selftest."""
    ar = "هذا شرح تعليمي مفصل لفكرة عملية يمكن تطبيقها في الحياة اليومية بخطوات واضحة وأمثلة بسيطة يفهمها المبتدئ بسهولة ويستطيع مراجعتها لاحقًا. "
    if "مخطط الكورس" in prompt:
        return {"summary": "كورس تجريبي يشرح الأساسيات خطوة بخطوة ويقود إلى تطبيق عملي صغير في النهاية.", "outcomes": ["يشرح الفكرة", "يطبق خطوة", "يقيّم النتيجة"],
                "modules": [{"title": f"وحدة {i}", "lessons": [f"درس {i}-1 تجريبي", f"درس {i}-2 تجريبي"]} for i in range(1, 4)]}
    if "اختبار ختامي" in prompt:
        return {"quiz": [{"q": f"سؤال تجريبي رقم {i} عن الدرس؟", "options": ["الخيار الأول", "الخيار الثاني", "الخيار الثالث", "الخيار الرابع"], "answer": i % 4, "why": "لأن هذا هو الخيار الصحيح حسب الشرح."} for i in range(6)]}
    return {"lessons": [{"title": f"عنوان الدرس {j}", "body": [ar * 2, ar * 2], "bullets": ["نقطة أولى", "نقطة ثانية"], "exercise": "نفّذ التمرين خلال خمسة عشر دقيقة ودوّن ملاحظاتك."} for j in (1, 2)]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=2)
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    backlog = json.load(open(os.path.join(HERE, "academy_backlog.json"), encoding="utf-8"))
    tracks, have = track_ids(), existing_ids()
    todo = [i for i in backlog["items"] if i["id"] not in have and i["track"] in tracks]
    print(f"backlog: {len(backlog['items'])} items, {len(todo)} still to generate")
    if a.selftest:
        item = {"track": "programming", "id": "selftest-course", "title": "كورس اختبار", "tags": []}
        c, err = generate(item, stub_chat_json, backlog["audiencesDefault"])
        assert not err and c, err
        bad = json.loads(json.dumps(c)); bad["quiz"][0]["options"] = ["أ", "أ", "ب", "ج"]
        assert check_quiz(bad["quiz"][0]), "validator should reject duplicate options"
        print("selftest ok:", sum(len(m["lessons"]) for m in c["modules"]), "lessons,", len(c["quiz"]), "quiz questions")
        return 0
    import llm
    made = 0
    for item in todo:
        if made >= a.count: break
        course, err = generate(item, llm.chat_json, backlog["audiencesDefault"])
        if course:
            print("wrote", write_course(item, course)); made += 1
        else:
            print(f"::warning::{item['id']} skipped: {err}")
            if err == "no outline": break    # model chain is down: stop instead of burning the run
    print(f"generated {made} course(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
