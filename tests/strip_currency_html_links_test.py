#!/usr/bin/env python3
"""Regression tests: wording cleanup must not rewrite routes or runtime code."""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
import strip_currency_terms as scrub

audio_payload = "A" * 64
audio_tag = f'<audio id="embedded" src="data:audio/mpeg;base64,{audio_payload}"></audio>'
html = """<!doctype html>
<a href="/games/jet-sky-polygon.html">Play Polygon</a>
<img src="../images/usdt-polygon-address.png" alt="Polygon network">
<script>const chain = "Polygon";</script>
<style>.polygon { color: red; }</style>
""" + audio_tag
out = scrub.clean(html, "games/index.html")
assert 'href="/games/jet-sky-polygon.html"' in out, out
assert 'src="../images/usdt-polygon-address.png"' in out, out
assert ">Play MDM1</a>" in out, out
assert '<script>const chain = "Polygon";</script>' in out, out
assert '<style>.polygon { color: red; }</style>' in out, out
assert audio_tag in out, out
assert "\\x01MDM1PROTECTED" not in out, out

json_data = '{"chain":"Polygon","label":"Polygon"}'
assert scrub.clean(json_data, "data/chains.json") == json_data

xml = '<urlset><url><loc>https://mdm1.org/games/jet-sky-polygon.html</loc></url></urlset>'
assert '<loc>https://mdm1.org/games/jet-sky-polygon.html</loc>' in scrub.clean(xml, "sitemap.xml")

print("currency cleanup link/runtime preservation: passed")
