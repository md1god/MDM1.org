'use strict';
/* CRM customer card: edit + delete actions, and the contract value default 49. */
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

const app = fs.readFileSync('office/app.js', 'utf8');
const api = fs.readFileSync('office/standalone-api.part.js', 'utf8');
const html = fs.readFileSync('office/index.html', 'utf8');
const dom = fs.readFileSync('office/dom-actions.part.js', 'utf8');

test('the customer modal defaults the contract value to 49', () => {
  assert.match(html, /id="custValueInput"[^>]*value="49"/);
  assert.doesNotMatch(html, /id="custValueInput"[^>]*value="200"/);
});

test('the customer card offers edit and delete wired through the action registry', () => {
  assert.match(app, /data-act="editCustomer" data-args="\$\{escAttr\(JSON\.stringify\(\[c\.id\]\)\)\}"/);
  assert.match(app, /data-act="deleteCustomer" data-args="\$\{escAttr\(JSON\.stringify\(\[c\.id\]\)\)\}"/);
  assert.match(dom, /editCustomer: callGlobal\('editCustomer'\)/);
  assert.match(dom, /deleteCustomer: callGlobal\('deleteCustomer'\)/);
  assert.match(app, /function editCustomer\(id\)/);
  assert.match(app, /async function deleteCustomer\(id\)/);
});

test('edit saves through PUT and delete through DELETE, both audited', () => {
  assert.match(api, /method === 'PUT' \|\| method === 'PATCH'/);
  assert.match(api, /method === 'DELETE'/);
  assert.match(api, /crm_customer_updated/);
  assert.match(api, /crm_customer_deleted/);
  assert.match(app, /method:editingId\?'PUT':'POST'/);
  assert.match(app, /method:'DELETE'/);
});

test('delete asks for confirmation and edit reuses the validated modal', () => {
  assert.match(app, /window\.confirm\('حذف العميل/);
  assert.match(app, /window\.__editingCustomerId=id/);
  assert.match(app, /resetCustomerModal/);
});
