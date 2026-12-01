#!/usr/bin/env python3
import argparse, json, sys, urllib.request, urllib.error

HEADERS = {
    'strict-transport-security': 'HSTS',
    'content-security-policy': 'CSP',
    'x-content-type-options': 'X-Content-Type-Options',
    'x-frame-options': 'X-Frame-Options',
    'referrer-policy': 'Referrer-Policy',
    'permissions-policy': 'Permissions-Policy',
    'cross-origin-opener-policy': 'COOP',
}

def audit(url):
    req = urllib.request.Request(url, method='HEAD', headers={'User-Agent': 'mdm1-office-security-officer/1.0'})
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            raw = {k.lower(): v.strip() for k, v in res.headers.items()}
            found = {label: raw[key] for key, label in HEADERS.items() if key in raw}
            if 'content-security-policy' in raw and 'frame-ancestors' in raw['content-security-policy'].lower():
                found['CSP frame-ancestors'] = raw['content-security-policy']
            missing = [label for key, label in HEADERS.items() if key not in raw]
            return {'url': url, 'status': res.status, 'headers': found, 'missing': missing, 'ok': not missing}
    except Exception as exc:
        return {'url': url, 'status': 0, 'headers': {}, 'missing': list(HEADERS.values()), 'ok': False, 'error': str(exc)}

def main():
    p = argparse.ArgumentParser(description='Audit HTTP security headers without secrets')
    p.add_argument('url')
    p.add_argument('--json', action='store_true')
    p.add_argument('--fail-on-missing', action='store_true')
    args = p.parse_args()
    result = audit(args.url)
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(f"{result['url']} HTTP {result['status']}")
        for label, value in result['headers'].items(): print(f"present: {label}: {value}")
        for label in result['missing']: print(f"missing/review: {label}")
        if result.get('error'): print(f"error: {result['error']}")
    if args.fail_on_missing and not result['ok']:
        return 2
    return 0

if __name__ == '__main__': sys.exit(main())
