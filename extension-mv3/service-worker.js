/* MDM1 Browser Agent — MV3 service worker.
   Receives signed commands only from https://mdm1.org/office/*.
   Closed action list; no eval, no remote code, no cookie/storage reads. */
'use strict';
importScripts('protocol.js');
var P = self.MDM1ExtensionProtocol;
var session = { publicKey: null, privateKey: null, paired: false, activeTabId: null, seen: new Set(), stopped: false };
var ALLOWLIST = [];

function originAllowed(sender) {
  return Boolean(sender && P.allowedOrigin(sender.origin) && /^https:\/\/mdm1\.org\/office\//.test(String(sender.url || '')));
}
function reply(portOrSend, payload) {
  try { portOrSend(payload); } catch (e) { /* receiver gone */ }
}
function showBar(tabId) {
  chrome.scripting.executeScript({ target: { tabId: tabId }, files: ['content.js'] }).catch(function () {});
}
function stopSession(tabId) {
  session.stopped = true;
  if (tabId != null) chrome.tabs.sendMessage(tabId, { type: 'agent_stop' }).catch(function () {});
}

/* Pairing: one-time code from the office, then a local ECDSA P-256 keypair.
   The one-time code is never stored and never sent to a third party. */
self.onMessageExternal = function (message, sender, sendResponse) {
  if (!originAllowed(sender)) { sendResponse({ ok: false, code: 'ORIGIN_NOT_ALLOWED' }); return; }
  if (message && message.type === 'pair') {
    if (!message.code || String(message.code).length < 6) { sendResponse({ ok: false, code: 'BAD_CODE' }); return; }
    P.generatePair().then(function (keys) {
      session.privateKey = keys.privateKey; session.publicKey = keys.publicKey; session.paired = true;
      return P.exportPublic(keys.publicKey);
    }).then(function (jwk) {
      session.seen = new Set(); session.stopped = false;
      sendResponse({ ok: true, publicKeyJwk: jwk });
    }).catch(function (e) { sendResponse({ ok: false, code: 'PAIR_FAILED', message: e.message }); });
    return true;
  }
  if (!session.paired) { sendResponse({ ok: false, code: 'NOT_PAIRED' }); return; }
  var env = message && message.envelope;
  var check = P.checkEnvelope(env, Date.now());
  if (!check.ok) { sendResponse({ ok: false, code: check.code }); return; }
  if (session.stopped) { sendResponse({ ok: false, code: 'AGENT_STOPPED' }); return; }
  if (P.replaySeen(env.nonce, session.seen)) { sendResponse({ ok: false, code: 'NONCE_REPLAY' }); return; }
  P.verify(env, new Uint8Array(message.signature), session.publicKey).then(function (valid) {
    if (!valid) { sendResponse({ ok: false, code: 'BAD_SIGNATURE' }); return; }
    if (!P.validAction(env.action)) { sendResponse({ ok: false, code: 'ACTION_NOT_ALLOWED' }); return; }
    var target = String((env.params && env.params.origin) || '');
    // The office origin itself is always permitted (open_tab needs it); anything
    // else must be explicitly allowlisted. With an empty ALLOWLIST this gate
    // used to reject even the office origin, so open_tab could never run and no
    // session tab was ever created.
    if (target && !P.allowedOrigin(target) && ALLOWLIST.indexOf(target) === -1) { sendResponse({ ok: false, code: 'ORIGIN_NOT_ALLOWED' }); return; }
    return dispatch(env, sendResponse);
  }).catch(function () { sendResponse({ ok: false, code: 'BAD_SIGNATURE' }); });
  return true;
};

function dispatch(env, sendResponse) {
  var p = env.params || {};
  if (env.action === 'open_tab') {
    if (!P.allowedOrigin(p.origin) && ALLOWLIST.indexOf(p.origin) === -1) { sendResponse({ ok: false, code: 'ORIGIN_NOT_ALLOWED' }); return; }
    chrome.tabs.create({ url: p.origin, active: true }, function (tab) {
      session.activeTabId = tab.id; showBar(tab.id); sendResponse({ ok: true, status: 'done' });
    });
    return;
  }
  var tabId = session.activeTabId;
  if (tabId == null) { sendResponse({ ok: false, code: 'NO_ACTIVE_TAB' }); return; }
  if (env.action === 'screenshot_local') {
    chrome.tabs.captureVisibleTab(null, { format: 'png' }, function (url) {
      sendResponse(url ? { ok: true, status: 'done', localDataUrl: url } : { ok: false, code: 'CAPTURE_FAILED' });
    });
    return;
  }
  chrome.tabs.sendMessage(tabId, { type: 'act', action: env.action, params: p, capabilityId: env.capabilityId }, function (res) {
    sendResponse(res && res.ok ? { ok: true, status: 'done' } : { ok: false, code: res && res.code || 'ACTION_FAILED' });
  });
}

/* The user can stop at any time from the extension popup or the visible bar. */
chrome.runtime.onMessage = function (message, sender, sendResponse) {
  if (message && message.type === 'stop') { stopSession(session.activeTabId); sendResponse({ ok: true }); }
  if (message && message.type === 'status') sendResponse({ paired: session.paired, stopped: session.stopped });
};
