#!/usr/bin/env python3
"""Build a Playwright storage_state.json for the ForoBeta executor
(.github/workflows/forum-executor.yml) from cookie name=value pairs.

Why: Hugging Face no longer lets new accounts create free compute
(Docker) Spaces, so the forum browser runs on free GitHub Actions
runners instead. The runner needs the MDM1 ForoBeta session cookies.

How (one time, by the owner):
  1. In Edge, open forobeta.com while logged in as MDM1.
  2. DevTools (F12) > Application > Cookies > https://forobeta.com
     Copy the values of the session cookies (xf_session and xf_user
     style names) - never paste them into chat or commits.
  3. Run:  python scripts/make_storage_state.py
     It reads FOROBETA_COOKIES="name=value; name2=value2" from the
     environment, writes forobeta-storage-state.json locally, and
     prints the base64 length. Add that base64 as the GitHub Actions
     secret FOROBETA_STORAGE_STATE_B64 (repo Settings > Secrets),
     then delete the local JSON file.
Sessions expire when ForoBeta rotates them; re-export when the
executor reports login failures.
"""
import base64
import json
import os
import sys


def parse_cookies(header):
    cookies = []
    for part in str(header or "").split(";"):
        part = part.strip()
        if not part or "=" not in part:
            continue
        name, value = part.split("=", 1)
        cookies.append({
            "name": name.strip(),
            "value": value.strip(),
            "domain": ".forobeta.com",
            "path": "/",
            "expires": -1,
            "httpOnly": True,
            "secure": True,
            "sameSite": "Lax",
        })
    return cookies


def main():
    header = os.environ.get("FOROBETA_COOKIES", "")
    cookies = parse_cookies(header)
    if not cookies:
        print("FOROBETA_COOKIES is empty. See the docstring of this script.")
        return 2
    state = {"cookies": cookies, "origins": []}
    out = os.path.join(os.getcwd(), "forobeta-storage-state.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(state, f)
    encoded = base64.b64encode(json.dumps(state).encode("utf-8")).decode("ascii")
    print("cookies:", len(cookies))
    print("wrote", out)
    print("base64 length (paste into the GH secret, not chat):", len(encoded))
    return 0


if __name__ == "__main__":
    sys.exit(main())
