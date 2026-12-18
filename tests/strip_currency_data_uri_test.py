import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / 'scripts'))
import strip_currency_terms as s


def test_base64_payload_is_untouched():
    payload = 'data:image/jpeg;base64,' + ('/9j/4AAQSkZJRgABAQAAAQABAAD/Polygon+DAI/Ethereum' * 20)
    html = f'<div style="background:url({payload})">Polygon</div>'
    out = s.clean(html, 'games/x/index.html')
    assert payload in out
    assert '>Polygon<' not in out
