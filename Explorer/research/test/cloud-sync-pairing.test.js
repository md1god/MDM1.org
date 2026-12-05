'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

test('QR pairing RPCs explain when the database migration is missing', async () => {
  const oldWindow = global.window;
  const oldFetch = global.fetch;
  try {
    assert.ok(global.crypto && global.crypto.subtle, 'WebCrypto is required by this Node runtime');
    assert.equal(typeof global.btoa, 'function', 'btoa is required by this Node runtime');
    global.window = {
      OFFICE_CONFIG: { auth: { supabaseUrl: 'https://example.supabase.co', publishableKey: 'test-public-key' } },
      addEventListener() {}
    };
    delete require.cache[require.resolve('../cloud-sync.js')];
    const CloudSync = require('../cloud-sync.js');
    const store = {
      put: async () => null, del: async () => null, get: async () => null,
      all: async () => [], clear: async () => null
    };
    const auth = { getToken: async () => 'test-jwt' };
    const client = CloudSync.create(store, auth);
    let calls = 0;
    global.fetch = async () => {
      calls++;
      return {
        ok: false,
        status: 404,
        text: async () => JSON.stringify({
          code: 'PGRST202',
          message: 'Could not find the function public.mufassir_pairing_create in the schema cache'
        })
      };
    };
    const expected = (error) => error.code === 'PAIRING_MIGRATION_REQUIRED' && /023_mufassir_device_pairing\.sql/.test(error.message);
    await assert.rejects(() => client.createPairing(), expected);
    const token = 'A'.repeat(43);
    await assert.rejects(() => client.consumePairing(token), expected);
    await assert.rejects(() => client.pairingStatus(token), expected);
    await assert.rejects(() => client.cancelPairing(token), expected);
    assert.equal(calls, 4);
  } finally {
    if (oldWindow === undefined) delete global.window; else global.window = oldWindow;
    if (oldFetch === undefined) delete global.fetch; else global.fetch = oldFetch;
    delete require.cache[require.resolve('../cloud-sync.js')];
  }
});
