#!/usr/bin/env node
/* Generates a VAPID (P-256) key pair for Web Push.
   The private key is written to a file OUTSIDE the repository (default
   ~/.mdm1/vapid-private.key) and is never printed; the public key is printed so
   it can be committed to data/push-config.json.
   Usage: node scripts/generate-vapid-keys.mjs [output-file] [--force] */
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const args = process.argv.slice(2);
const force = args.includes('--force');
const out = args.find((a) => !a.startsWith('--')) || join(homedir(), '.mdm1', 'vapid-private.key');
if (existsSync(out) && !force) {
  console.error('Refusing to overwrite ' + out + ' (pass --force to replace it).');
  process.exit(1);
}
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const pub = publicKey.export({ format: 'jwk' });
const priv = privateKey.export({ format: 'jwk' });
const raw = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, 'base64url'), Buffer.from(pub.y, 'base64url')]).toString('base64url');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ publicKey: raw, privateKey: priv.d }), { mode: 0o600 });
console.log('Public key (commit to data/push-config.json): ' + raw);
console.log('Private key saved to ' + out + ' (put it in GitHub secrets as VAPID_PRIVATE_KEY; never commit it).');
