#!/usr/bin/env python3
"""Build a Playwright storage_state.json for one platform's saved session
(ForoBeta executor, daily video publisher) from cookie name=value pairs.

Why: unattended browsers (GitHub Actions) cannot log in, and no tool can read
a browser's HttpOnly cookies for you - the owner copies them once from DevTools.

How (one time per platform, by the owner):
  1. Open the platform in Edge while logged in (tiktok, instagram, threads,
     youtube, snapchat, forobeta).
  2. DevTools (F12) > Application > Cookies > https://<platform> and copy the
     values of the session cookies as "name=value; name2=value2".
     Never paste them into chat or a commit.
  3. Run (locally, from the repo):
       python scripts/make_storage_state.py --platform tiktok --cookies "name=value; ..."
     It writes tiktok-storage-state.json and tiktok-storage-state.b64.
  4. Put the .b64 content into the GitHub Actions secret
     TIKTOK_STORAGE_STATE_B64 (repo Settings > Secrets), then delete both files.
Sessions expire when the platform rotates them; re-export when the executor
reports login failures.
"""
import base64
import json
import os
import sys


def parse_cookies(header, domain='.forobeta.com'):
    cookies = []
    for part in str(header or "").split(";"):
        part = part.strip()
        if not part or "=" not in part:
            continue
        name, value = part.split("=", 1)
        cookies.append({
            "name": name.strip(),
            "value": value.strip(),
            "domain": domain,
            "path": "/",
            "expires": -1,
            "httpOnly": True,
            "secure": True,
            "sameSite": "Lax",
        })
    return cookies


# One-time session export for the daily video line (video-publish.py) and the
# forum executor. The cookie values are the owner's: paste them into the local
# terminal, never into the chat or a commit.
PLATFORM_DOMAINS = {
    "forobeta": ".forobeta.com",
    "tiktok": ".tiktok.com",
    "instagram": ".instagram.com",
    "threads": ".threads.com",
    "youtube": ".youtube.com",
    "snapchat": ".snapchat.com",
}


def state_for(platform, header):
    """(file name, storage_state, base64) for one platform's cookie header."""
    domain = PLATFORM_DOMAINS.get(platform)
    if not domain:
        raise ValueError("unknown platform: " + str(platform) + " (one of " + ", ".join(PLATFORM_DOMAINS) + ")")
    cookies = parse_cookies(header, domain)
    if not cookies:
        raise ValueError("no cookies given for " + platform)
    state = {"cookies": cookies, "origins": []}
    encoded = base64.b64encode(json.dumps(state).encode("utf-8")).decode("ascii")
    return platform + "-storage-state", state, encoded


def main(argv=None):
    import argparse
    ap = argparse.ArgumentParser(description="Build a Playwright storage_state for one platform (one-time session export).")
    ap.add_argument("--platform", default="forobeta", choices=sorted(PLATFORM_DOMAINS))
    ap.add_argument("--cookies", default="", help="the cookie header 'name=value; name2=value2' from the browser DevTools")
    ap.add_argument("--out-dir", default="")
    args = ap.parse_args(argv)
    header = args.cookies or os.environ.get(args.platform.upper() + "_COOKIES", "") or os.environ.get("FOROBETA_COOKIES", "")
    try:
        name, state, encoded = state_for(args.platform, header)
    except ValueError as e:
        print(str(e) + ". See the docstring of this script.")
        return 2
    out_dir = args.out_dir or os.getcwd()
    os.makedirs(out_dir, exist_ok=True)
    json_path = os.path.join(out_dir, name + ".json")
    b64_path = os.path.join(out_dir, name + ".b64")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(state, f)
    # The base64 goes to a file, never to the terminal/chat: it IS the secret.
    with open(b64_path, "w", encoding="utf-8") as f:
        f.write(encoded)
    print("platform:", args.platform, "cookies:", len(state["cookies"]))
    print("wrote", json_path)
    print("wrote", b64_path, "(paste its content into the GitHub secret " + args.platform.upper() + "_STORAGE_STATE_B64, then delete both files)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
