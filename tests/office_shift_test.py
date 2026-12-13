import json, sys, types, tempfile
from pathlib import Path
sys.path.insert(0, "scripts")
import office_shift as o
good = {k: "نص كافٍ للاختبار هنا" for k in o.REQUIRED}
fake = types.ModuleType("llm"); fake.chat_json = lambda *a, **k: good
sys.modules["llm"] = fake
tmp = Path(tempfile.mkdtemp()) / "s.json"; o.OUT = tmp
assert o.main() == 0 and json.loads(tmp.read_text())["items"][0]["buyers"]
fake.chat_json = lambda *a, **k: {"buyers": "x"}
n = len(json.loads(tmp.read_text())["items"]); assert o.main() == 1
assert len(json.loads(tmp.read_text())["items"]) == n
# a recent study makes a scheduled run a no-op that does not call the model
o.os.environ["MIN_HOURS"] = "5.5"
assert o.main() == 0 and len(json.loads(tmp.read_text())["items"]) == n
del o.os.environ["MIN_HOURS"]
assert o.valid(good) and not o.valid({})
print("OK")
