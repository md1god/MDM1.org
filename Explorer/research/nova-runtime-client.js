/* Explorer NOVA receipt verifier client.
 * Re-executes a nova.receipt/0.1 receipt INSIDE the browser (research/nova-verify.mjs).
 * No server, token, or network access is involved; the earlier local HTTP bridge was removed.
 * "verified" means the result reproduces from the embedded program and inputs; it does not
 * identify who made the receipt or confirm that the program tests the intended claim.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ExplorerNovaRuntime = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MAX_RECEIPT_CHARS = 1500000;
  var verifierPromise = null;

  function loadVerifier() {
    if (!verifierPromise) {
      verifierPromise = import('./nova-verify.mjs').catch(function (error) {
        verifierPromise = null;
        throw new Error('تعذر تحميل مدقق NOVA: ' + String(error && error.message || error));
      });
    }
    return verifierPromise;
  }

  function verify(receiptText) {
    return Promise.resolve().then(function () {
      if (typeof receiptText !== 'string' || !receiptText.trim()) throw new Error('نص إيصال NOVA مطلوب');
      if (receiptText.length > MAX_RECEIPT_CHARS) throw new Error('الإيصال أكبر من الحد المسموح');
      return loadVerifier().then(function (mod) { return mod.verifyReceiptText(receiptText); });
    });
  }

  function verifyAndSave(options) {
    options = options || {};
    if (!options.bridge || typeof options.bridge.save !== 'function') {
      return Promise.reject(new Error('جسر حفظ تجارب Explorer غير متاح'));
    }
    return verify(options.receiptText).then(function (outcome) {
      var receipt = null;
      try { receipt = JSON.parse(options.receiptText); } catch (_) { receipt = null; }
      var payload = { outcome: outcome };
      if (receipt && outcome.status !== 'failed') payload.receipt = receipt;
      return options.bridge.save({
        kind: 'nova-run',
        title: options.title || 'تحقق إيصال NOVA',
        source: 'nova-browser-verifier',
        status: outcome.status,
        metadata: {
          runtime: 'nova-browser-verifier/0.1',
          claim: 'reproducible-only',
          graph: receipt && typeof receipt.graph === 'string' ? receipt.graph.slice(0, 100) : null
        },
        payload: payload
      }).then(function (record) { return { outcome: outcome, record: record }; });
    });
  }

  return { verify: verify, verifyAndSave: verifyAndSave };
}));
