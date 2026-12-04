#!/usr/bin/env python3
"""Audit HTTP security headers without secrets.

Uses GET (the method a browser actually uses for the page) with redirects
followed, and reports the final URL and status. A network failure is reported
as unreachable, not as "all headers missing". Accepts one or more URLs.
"""
import argparse
import json
import sys
import urllib.error
import urllib.request

HEADERS = {
    'strict-transport-security': 'HSTS',
    'content-security-policy': 'CSP',
    'x-content-type-options': 'X-Content-Type-Options',
    'x-frame-options': 'X-Frame-Options',
    'referrer-policy': 'Referrer-Policy',
    'permissions-policy': 'Permissions-Policy',
    'cross-origin-opener-policy': 'COOP',
}
UA = 'mdm1-office-security-officer/1.0'


def _result(url, status, raw, reachable, error=''):
    found = {label: raw[key] for key, label in HEADERS.items() if key in raw}
    if 'content-security-policy' in raw and 'frame-ancestors' in raw['content-security-policy'].lower():
        found['CSP frame-ancestors'] = raw['content-security-policy']
    missing = [label for key, label in HEADERS.items() if key not in raw]
    return {
        'url': url,
        'status': status,
        'method': 'GET',
        'reachable': reachable,
        'headers': found,
        'missing': missing,
        'ok': reachable and 200 <= status < 300 and not missing,
    }


def audit(url):
    req = urllib.request.Request(url, method='GET', headers={'User-Agent': UA, 'Accept': 'text/html,*/*;q=0.8'})
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            raw = {k.lower(): v.strip() for k, v in res.headers.items()}
            result = _result(url, res.status, raw, True)
            result['final_url'] = res.geturl()
            return result
    except urllib.error.HTTPError as exc:
        raw = {k.lower(): v.strip() for k, v in exc.headers.items()}
        result = _result(url, exc.code, raw, True)
        result['error'] = f'HTTP {exc.code}'
        result['final_url'] = exc.geturl()
        return result
    except Exception as exc:  # DNS, TLS, timeout, connection reset
        result = _result(url, 0, {}, False)
        result['error'] = str(exc)
        return result


def main():
    p = argparse.ArgumentParser(description='Audit HTTP security headers without secrets')
    p.add_argument('url', nargs='+')
    p.add_argument('--json', action='store_true')
    p.add_argument('--fail-on-missing', action='store_true')
    args = p.parse_args()
    results = [audit(u) for u in args.url]
    payload = results[0] if len(results) == 1 else {'results': results}
    if args.json:
        print(json.dumps(payload, ensure_ascii=False, indent=2))
    else:
        for result in results:
            print(f"{result['url']} HTTP {result['status']} ({'reachable' if result['reachable'] else 'unreachable'})")
            for label, value in result['headers'].items():
                print(f"present: {label}: {value}")
            for label in result['missing']:
                print(f"missing/review: {label}")
            if result.get('error'):
                print(f"error: {result['error']}")
    if args.fail_on_missing and not all(r['ok'] for r in results):
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main())
