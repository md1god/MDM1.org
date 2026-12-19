#!/usr/bin/env python3
"""Daily queue: turns the project PLANS in pages-registry.json into client-side apps, 30 per day.

- Plans = registry entries whose title contains "خطة مشروع كاملة"; their text is read from pages/<number>.html.
- Position in the queue lives in data/plan-queue.json (done / skipped / failed, with reasons). Nothing is built twice.
- For each plan: the model writes an app spec (or says it cannot be a client-side app), the spec goes through the SAME gates as
  every other app (scripts/add_app.py validate), then is handed to .github/workflows/add-app.yml (which tests it in a browser and publishes).
- Environment: PLAN_PER_DAY (default 30), PLAN_DRY=1 (no dispatch, no state write), PLAN_MOCK=<json file> (offline test of the model answer).
"""
import contextlib, datetime as dt, io, json, os, re, subprocess, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import llm as LLM
import trend_pages as T

REG, STATE = os.path.join(ROOT, "pages-registry.json"), os.path.join(ROOT, "data", "plan-queue.json")
MARK = "خطة مشروع كاملة"
PER_DAY = int(os.environ.get("PLAN_PER_DAY", "30"))
MAX_FAILS = 3          # a plan that failed this many runs in a row is parked; a model outage never marks plans as finished
LIMIT = 55000          # GitHub caps workflow_dispatch inputs at ~65k characters
ATTEMPTS = 2           # model tries per plan before it is marked failed
ARABIC = "Arabic"


def plans():
    """Ordered list of (number, title) for every plan page, oldest first."""
    reg = json.load(open(REG, encoding="utf-8"))
    out = [(str(x["number"]), x["title"]) for x in reg if MARK in str(x.get("title", "")) and str(x.get("number", "")).isdigit()]
    return sorted(out, key=lambda p: int(p[0]) if p[0].isdigit() else 10**9)


def plan_text(num):
    """Visible Arabic text of the plan page, scripts and styles removed, capped for the prompt."""
    try: h = open(os.path.join(ROOT, "pages", num + ".html"), encoding="utf-8").read()
    except OSError: return ""
    h = re.sub(r"<script.*?</script>|<style.*?</style>", " ", h, flags=re.S)
    m = re.search(r'<main[^>]*class="page-content"[^>]*>(.*?)</main>', h, re.S)
    t = T.html.unescape(re.sub(r"<[^>]+>", " ", m.group(1) if m else h))
    return re.sub(r"\s+", " ", t).strip()[:6000]


def load_state():
    try: return json.load(open(STATE, encoding="utf-8"))
    except (OSError, ValueError): return {"done": {}}


def app_slugs():
    try: return {a["slug"] for a in json.load(open(os.path.join(ROOT, "data", "apps.json"), encoding="utf-8"))["apps"]}
    except Exception: return set()


def gate(r):
    """None when the repo's own app gates accept the spec, else the reason (fed back to the model)."""
    if not isinstance(r, dict) or not isinstance(r.get("slug"), str): return "not a JSON object with a slug"
    import add_app
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            add_app.validate(dict(r), app_slugs())
    except SystemExit:
        return buf.getvalue().strip().split("rejected:")[-1].strip() or "rejected"
    r["css"] = r.get("css") if isinstance(r.get("css"), str) else ""
    if len(json.dumps(r, ensure_ascii=False)) > LIMIT: return "too large: keep the whole JSON under 50000 characters"
    return None


PROMPT = """You are turning ONE project plan (a written business/product plan in Arabic) into ONE small free web app.

NEVER label the tool, app or page as Arabic: the words Arabic / عربي / عربية / بالعربية / العربية must not appear in the title, h1, description, FAQ, body text or slug (unless the product is truly about the Arabic language itself). It is a global product for every visitor in the world, and the page is auto-translated, so write it like a normal international product page. 

FIRST decide feasibility. Answer feasible=false (and do not build) when the plan's core cannot run as a client-side page:
it needs a server, accounts, payments, a blockchain/token, real investment or returns, medical or legal advice, or personal data about others.
Never promise prices, returns or profits in the app.

If feasible, build the single most useful core feature of the plan as ONE original app:
- all visible text in {lang}; vanilla JavaScript; no network calls, no external libraries, no storage of personal data;
- SOURCE RIGHTS: inspired only by the plan's general function; never copy code, text, design, names or logos from any external site or repository, and never simulate a closed product's UI or branding;
- CLAIMS: no statistics, percentages, superlatives or language-count claims unless the same text carries a verifiable source URL;
- SENSITIVE DATA (health/finance/personal): the visible disclaimer للتدوين فقط، ولا يغني عن المختص، ولا تُحفظ بيانات أو تُرسل is REQUIRED;
- NEVER assign user text to innerHTML (not even through an escape helper): use textContent, or createElement and append the text. The ONLY allowed innerHTML is a static literal. Never use localStorage; never write join('\\\\n')/split('\\\\n') with a double backslash - use '\\n';
- body_html holds the markup with ids (label/input/select/textarea/button/canvas); wrap results in <div class="out" id="out">;
- NO <script>, <style>, <link>, on* attributes or external URLs in body_html; script_js wires the ids;
- JavaScript: write arrow functions only; the words function, eval, Function, Reflect, Proxy, this[, location, history, open(, fetch, localStorage, window.open, setTimeout with a string, and any "http:"/"https:" text are FORBIDDEN in script_js;
- optional "css" string (no @import, no url()); intro paragraph of at least 80 words that starts with a quick answer;
- the whole JSON under 45000 characters.

Return ONLY JSON:
{"feasible": true|false, "reason": "short reason if not feasible",
 "slug": "ascii-kebab", "title": "{lang} SEO title <=70 chars", "h1": "{lang} heading", "description": "{lang} meta description 110-160 chars",
 "body_html": "", "script_js": "", "css": "", "faq": [{"q": "", "a": ""}, 3 to 5 items],
 "source_url": "the plan page", "source_license": "none-original", "originality_statement": "one sentence saying it was built from scratch, with the source link and license"}

PLAN TITLE: {title}
PLAN TEXT:
{text}
"""


def ask(title, text, feedback=""):
    if os.environ.get("PLAN_MOCK"): return json.load(open(os.environ["PLAN_MOCK"], encoding="utf-8"))
    msg = PROMPT.replace("{lang}", ARABIC).replace("{title}", title).replace("{text}", text)
    if feedback: msg += "\nYour previous answer was rejected because: " + feedback + ". Fix exactly that and return the full JSON again."
    return LLM.chat_json(msg, max_tokens=9000, temperature=0.4)


def build_one(num, title):
    """(status, detail): status is built | skipped | rejected | failed.

    rejected = the gate refused the answer twice; it is parked and never retried,
    because the same spec would be rejected again."""
    text = plan_text(num)
    if len(text) < 200: return "failed", "plan page not readable"
    import add_app
    feedback, last = "", "no answer"
    for _ in range(ATTEMPTS):   # first answer + ONE regeneration with the reason
        r = ask(title, text, feedback)
        if not r: last = "no model answer"; continue
        if r.get("feasible") is False: return "skipped", str(r.get("reason", "not a client-side app"))[:200]
        # Always complete the private source record (link, license, from-scratch sentence).
        add_app.source_record(r, "https://mdm1.org/pages/%s.html" % num, "none-original", "internal-plan",
                              " from our own project plan page #%s" % num)
        fb = gate(r)
        if not fb:
            ok, why = add_app.local_publish(r)   # the REAL script must print PUBLISHED first
            if ok: return "built", json.dumps(r, ensure_ascii=False)
            fb = "the publish script rejected it: " + why
        feedback = last = fb
    return "rejected", last[:200]


def commit_for_plan(log_text, num):
    """SHA of the publish commit that names plan #<num>, or '' when it is not there."""
    for line in str(log_text or "").splitlines():
        if "App from Scout" in line and ("plan #%s" % num) in line:
            return line.split()[0]
    return ""


def wait_add_app(num, max_wait=900):
    """(published, detail): wait for the dispatched run and read the plan number back
    from the commit it pushed. A failed run returns its real reason, never a vague
    'could not determine'. add-app.yml keeps ONE pending run per concurrency group."""
    if os.environ.get("PLAN_DRY"): return True, "dry-run"
    import time
    time.sleep(20)   # the run needs a moment to appear in the list
    waited, run = 20, None
    while waited < max_wait:
        try:
            out = subprocess.run(["gh", "run", "list", "--workflow", "add-app.yml", "--limit", "1", "--json", "databaseId,status,conclusion"],
                                 capture_output=True, text=True, timeout=60, check=True).stdout
            runs = json.loads(out)
        except (subprocess.SubprocessError, OSError, ValueError) as e:
            return False, "could not read the add-app run: " + type(e).__name__
        if runs:
            run = runs[0]
            if run.get("status") == "completed": break
        time.sleep(20); waited += 20
    if not run: return False, "no add-app run appeared after %ds" % max_wait
    if run.get("conclusion") != "success":
        return False, "add-app run %s ended %s" % (run.get("databaseId"), run.get("conclusion"))
    subprocess.run(["git", "fetch", "origin", "main"], capture_output=True, text=True)
    log = subprocess.run(["git", "log", "origin/main", "-30", "--format=%H %s"],
                         capture_output=True, text=True, encoding="utf-8", errors="replace").stdout
    sha = commit_for_plan(log, num)
    if sha: return True, sha
    return False, "the run succeeded but no commit on main names plan #%s (looked at the last 30)" % num


def dispatch(app, num):
    """(published, detail): hand the spec to add-app.yml and wait for the real result."""
    if os.environ.get("PLAN_DRY"): print("dry run, would dispatch", app["slug"]); return True, "dry-run"
    try:
        subprocess.run(["gh", "workflow", "run", "add-app.yml",
                        "-f", "app_json=" + json.dumps(app, ensure_ascii=False),
                        "-f", "source_page=" + str(num)], check=True, timeout=120)
    except (subprocess.SubprocessError, OSError) as e:
        print("::warning::dispatch failed:", type(e).__name__); return False, "dispatch failed: " + type(e).__name__
    return wait_add_app(num)


def save(state):
    if os.environ.get("PLAN_DRY"): return
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    json.dump(state, open(STATE, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


RANK_PROMPT = """Rate the REAL-WORLD DEMAND for the product need behind each project plan below, 0-100.
High (70-100): an evergreen need that millions of people have all year round and search for every day (converters, calculators, editors, planners,
trackers, generators, checkers, utilities, study/writing/business helpers), AND a client-side web page can do the whole job offline.
Low (0-30): a fad or a short trend, a niche nobody searches for, something that needs a server, accounts, payments, a blockchain or real data feeds.
Return ONLY JSON {"scores": {"<id>": <0-100>, ...}} with every id.
PLANS:
"""
RANK_BATCH, RANK_MAX = 25, 100   # plans scored per prompt / per run (scores are cached in the state file)


def rank(todo, state):
    """Score the plans' demand once (cached in state['demand']) and return todo sorted highest demand first."""
    dem = state.setdefault("demand", {})
    need = [(n, t) for n, t in todo if n not in dem][:RANK_MAX]
    for i in range(0, len(need), RANK_BATCH):
        part = need[i:i + RANK_BATCH]
        lines = "\n".join("%s: %s | %s" % (n, t.replace(MARK, "").strip(" —-"), plan_text(n)[:220]) for n, t in part)
        if os.environ.get("PLAN_MOCK"): break
        r = LLM.chat_json(RANK_PROMPT + lines, max_tokens=3000, temperature=0.1)
        sc = r.get("scores") if isinstance(r, dict) else None
        if not isinstance(sc, dict): print("::warning::demand ranking: no usable answer for a batch"); continue
        for n, _t in part:
            try: dem[n] = max(0, min(100, int(float(sc[n]))))
            except (KeyError, TypeError, ValueError): pass
    # Unscored plans go after the scored ones; ties keep the old (oldest first) order.
    return sorted(todo, key=lambda x: -dem.get(x[0], -1))


def main():
    state = load_state()
    todo = [(n, t) for n, t in plans() if n not in state["done"] and state.get("failed", {}).get(n, 0) < MAX_FAILS]
    todo = rank(todo, state)
    save(state)
    print("top demand:", [(n, state["demand"].get(n)) for n, _ in todo[:PER_DAY]])
    print("plans total %d, done %d, left %d, today %d" % (len(plans()), len(state["done"]), len(todo), PER_DAY))
    today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    used = set()
    for num, title in todo[:PER_DAY]:
        status, detail = build_one(num, title)
        print("::notice::plan %s -> %s" % (num, status))
        if status == "failed":   # not finished: counted, retried on a later run, parked after MAX_FAILS
            state.setdefault("failed", {})[num] = state.get("failed", {}).get(num, 0) + 1
            print("::warning::plan %s failed (%d of %d): %s" % (num, state["failed"][num], MAX_FAILS, detail[:200]))
            save(state); continue
        state["done"][num] = {"status": status, "detail": detail[:200] if status != "built" else "", "date": today, "title": title}
        if status == "built":
            app = json.loads(detail)
            if app["slug"] in used or app["slug"] in app_slugs():   # two plans, one slug: keep both
                app["slug"] = app["slug"] + "-" + num
                if gate(app) is not None: app["slug"] = "plan-" + num
            ok, info = dispatch(app, num)
            if not ok:
                state["done"].pop(num, None)   # not published: stays in the queue for a later run
                state.setdefault("failed", {})[num] = state.get("failed", {}).get(num, 0) + 1
                print("::warning::plan %s not published (%d of %d): %s" % (num, state["failed"][num], MAX_FAILS, info[:200]))
                save(state); continue
            used.add(app["slug"])
            state["done"][num]["slug"] = app["slug"]
            state["done"][num]["published"] = info[:80]
        elif status == "rejected":
            print("::warning::plan %s parked after two gate rejections: %s" % (num, detail[:200]))
        else:
            print("::warning::plan %s %s: %s" % (num, status, detail[:200]))
        save(state)   # after every plan, so a crash later never sends the same plan twice


if __name__ == "__main__":
    main()
