'use strict';
/* Inventory ERP (StockNest): data export/import, printable invoices and real
   Code 39 barcodes. The app is one HTML file, so the inline IIFE runs in a vm
   with a minimal fake DOM and the pure API it exposes is tested directly. */
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const html = fs.readFileSync('apps/browser-inventory-erp.html', 'utf8');
const blocks = [...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application\/ld\+json")[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
assert.ok(blocks.length, 'inline app script found');

function fakeElement(id) {
  return {
    id, value: '', innerHTML: '', textContent: '', hidden: false, className: '', style: {}, files: [],
    addEventListener() {}, appendChild() {}, removeChild() {}, click() {}, setAttribute() {},
    getAttribute() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; }
  };
}

const elements = new Map();
const document = {
  readyState: 'complete',
  getElementById: (id) => { if (!elements.has(id)) elements.set(id, fakeElement(id)); return elements.get(id); },
  addEventListener() {},
  createElement: (tag) => fakeElement('new-' + tag),
  body: fakeElement('body')
};
const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k)
};
const window = { confirm: () => true, print: () => {}, addEventListener() {} };
const ctx = {
  window, document, localStorage,
  setTimeout, console, JSON, Date, Math, Number, String, Array, Object, parseInt, parseFloat, isNaN, RegExp
};
vm.createContext(ctx);
vm.runInContext(blocks[blocks.length - 1], ctx);
const api = window.InventoryERP;
assert.ok(api, 'window.InventoryERP must be exposed');

const sampleDb = () => ({
  products: [{ id: 'p_1', name: 'أرز', sku: 'RZ-100', cost: 20, price: 30, qty: 5, min: 1, wh: 'wh_1' }],
  warehouses: [{ id: 'wh_1', name: 'الرئيسي' }],
  invoices: [{ id: 'inv_1', type: 'sale', partyId: 'pt_1', date: '2026-12-14', items: [{ pid: 'p_1', name: 'أرز', qty: 2, price: 30, cost: 20 }], total: 60, profit: 20 }],
  parties: [{ id: 'pt_1', name: 'عميل نقدي', type: 'customer', phone: '' }],
  payments: [], expenses: [], users: [{ id: 'u_1', name: 'مدير', role: 'admin' }], seq: {}
});

test('export then import keeps the whole database', () => {
  const payload = api.exportPayload(sampleDb());
  assert.equal(payload.app, 'StockNest');
  assert.equal(payload.version, 1);
  assert.ok(payload.exportedAt);
  const back = api.importPayload(JSON.stringify(payload));
  assert.equal(back.ok, true);
  assert.equal(JSON.stringify(back.db.products), JSON.stringify(sampleDb().products));
  assert.equal(JSON.stringify(back.db.invoices), JSON.stringify(sampleDb().invoices));
  assert.equal(back.db.users[0].role, 'admin');
});

test('import accepts a raw database object and fills missing lists', () => {
  const raw = sampleDb(); delete raw.payments; delete raw.expenses; delete raw.seq;
  const back = api.importPayload(JSON.stringify(raw));
  assert.equal(back.ok, true);
  assert.equal(JSON.stringify(back.db.payments), '[]');
  assert.equal(JSON.stringify(back.db.expenses), '[]');
  assert.equal(JSON.stringify(back.db.seq), '{}');
});

test('import refuses invalid JSON and unknown shapes instead of wiping data', () => {
  assert.equal(api.importPayload('{nope').ok, false);
  assert.match(api.importPayload('{nope').error, /JSON/);
  const wrong = api.importPayload(JSON.stringify({ hello: 1 }));
  assert.equal(wrong.ok, false);
  assert.match(wrong.error, /products/);
});

test('every Code 39 character has nine elements and exactly three wide ones', () => {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%*';
  for (const ch of chars) {
    const els = api.code39Elements(ch);
    assert.ok(Array.isArray(els), ch + ' must encode');
    assert.equal(els.length, 9, ch + ' has nine elements');
    assert.equal(els.filter((x) => x === 'w').length, 3, ch + ' has exactly three wide elements');
    els.forEach((x, i) => assert.ok(x === 'n' || x === 'w'));
  }
});

test('Code 39 patterns match the documented two-out-of-five encoding', () => {
  assert.equal(api.code39Elements('1').join(''), 'wnnwnnnnw');
  assert.equal(api.code39Elements('A').join(''), 'wnnnnwnnw');
  assert.equal(api.code39Elements('0').join(''), 'nnnwwnwnn');
  assert.equal(api.code39Elements('*').join(''), 'nwnnwnwnn');
  /* $ / + % verified against bwip-js bcid=code39 (the previous narrow-space
     order was rotated and has been corrected). */
  assert.equal(api.code39Elements('$').join(''), 'nwnwnwnnn');
  assert.equal(api.code39Elements('/').join(''), 'nwnwnnnwn');
  assert.equal(api.code39Elements('+').join(''), 'nwnnnwnwn');
  assert.equal(api.code39Elements('%').join(''), 'nnnwnwnwn');
  const dollar = api.code39Elements('$');
  assert.ok(dollar.filter((x, i) => i % 2 === 0).every((x) => x === 'n'), 'the four punctuation chars have narrow bars only');
  assert.equal(api.code39Elements('#'), null, 'unsupported characters are refused');
});

test('the barcode SVG draws one bar per bar element for start, data and stop', () => {
  const svg = api.barcodeSvg('RZ-100');
  assert.match(svg, /^<svg /);
  assert.match(svg, /aria-label="Code 39 RZ-100"/);
  assert.match(svg, />RZ-100</);
  const bars = (svg.match(/<rect x=/g) || []).length;
  /* Each character has five bars; '*' + 6 characters + '*'. */
  assert.equal(bars, (6 + 2) * 5);
});

test('a printable invoice shows the party and the lines but never cost or profit', () => {
  const inv = sampleDb().invoices[0];
  const out = api.invoicePrintHtml(inv, sampleDb().parties);
  assert.match(out, /فاتورة بيع/);
  assert.match(out, /عميل نقدي/);
  assert.match(out, /أرز/);
  assert.match(out, /الإجمالي/);
  assert.doesNotMatch(out, /ربح|تكلفة/);
});
