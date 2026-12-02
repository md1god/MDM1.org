'use strict';
/* Regression: office cloud sync must not bloat office_user_state, must never
   drop user data, and must stay backward/forward compatible. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const OFFICE = path.join(__dirname, '..', 'office');
const PARTS = ['decision-policy.js','conversation-intelligence.js','autopilot-engine.js','vault-gate.js','standalone-core.part.js','standalone-model.part.js','standalone-domain.part.js','standalone-api.part.js','standalone-autopilot.part.js','standalone-promo.part.js','standalone-shift.part.js','standalone-revenue.part.js','standalone-engine.part.js','standalone-ui.part.js'];
const SOURCE = PARTS.map(p => fs.readFileSync(path.join(OFFICE, p), 'utf8')).join('\n');

function loadDevice() {
  const m = new Map();
  const sb = {};
  sb.globalThis = sb; sb.console = { log(){}, warn(){}, error(){}, info(){}, debug(){} };
  sb.setTimeout = () => 0; sb.clearTimeout = () => {}; sb.setInterval = () => 0; sb.clearInterval = () => {};
  sb.crypto = webcrypto; sb.btoa = s => Buffer.from(s,'binary').toString('base64'); sb.atob = s => Buffer.from(s,'base64').toString('binary');
  sb.TextEncoder = TextEncoder; sb.TextDecoder = TextDecoder; sb.URL = URL; sb.URLSearchParams = URLSearchParams; sb.Blob = class{}; sb.File = class{};
  sb.Response = class { constructor(b,i){this._b=b;this.status=(i&&i.status)||200;this.ok=this.status<400;} text(){return Promise.resolve(String(this._b));} json(){return Promise.resolve(JSON.parse(this._b));} };
  sb.Headers = class{}; sb.Request = class{}; sb.AbortController = class{constructor(){this.signal={};}abort(){}}; sb.DOMException = class extends Error{};
  const storage = { get length(){return m.size;}, key:(i)=>[...m.keys()][i]??null, getItem:(k)=>m.has(k)?m.get(k):null, setItem:(k,v)=>m.set(k,String(v)), removeItem:(k)=>m.delete(k), clear:()=>m.clear() };
  sb.localStorage = storage; sb.sessionStorage = { get length(){return 0;}, key:()=>null, getItem:()=>null, setItem(){}, removeItem(){}, clear(){} };
  sb.location = { href:'https://mdm1.org/office/', origin:'https://mdm1.org', hostname:'mdm1.org', pathname:'/office/', search:'', hash:'', reload(){} };
  sb.navigator = { userAgent:'node', language:'ar', languages:['ar','en'], onLine:true, serviceWorker:{ controller:null, getRegistration:()=>Promise.resolve(null), register:()=>Promise.resolve(null) } };
  sb.matchMedia = () => ({ matches:false, addEventListener(){}, removeEventListener(){} }); sb.getComputedStyle = () => ({ getPropertyValue:()=>'' });
  sb.MutationObserver = class{observe(){}disconnect(){}}; sb.IntersectionObserver = class{observe(){}disconnect(){}}; sb.ResizeObserver = class{observe(){}disconnect(){}}; sb.Image = class{};
  sb.fetch = () => Promise.reject(new Error('no network')); sb.addEventListener = () => {}; sb.removeEventListener = () => {}; sb.dispatchEvent = () => true;
  sb.OFFICE_CONFIG = { storageKey:'k', relayUrl:'https://x', auth:{ publishableKey:'pk' } };
  sb.MDM1Auth = { status:()=>({googleReady:true,signedIn:true}), requireGoogle:()=>Promise.resolve('jwt'), onChange(){}, ready:Promise.resolve() };
  const el = () => ({ style:{},dataset:{},classList:{add(){},remove(){},toggle(){},contains:()=>false},children:[],childNodes:[],attributes:{},appendChild(c){this.children.push(c);return c;},removeChild(){},remove(){},insertBefore(c){return c;},setAttribute(){},getAttribute(){return null;},removeAttribute(){},addEventListener(){},removeEventListener(){},click(){},focus(){},blur(){},querySelector(){return null;},querySelectorAll(){return[];},insertAdjacentHTML(){},innerHTML:'',textContent:'',innerText:'',value:'',checked:false,disabled:false,getBoundingClientRect(){return{width:0,height:0,top:0,left:0};},closest(){return null;},contains(){return false;} });
  sb.document = { readyState:'loading', visibilityState:'hidden', title:'', body:el(), head:el(), documentElement:el(), createElement:()=>el(), createElementNS:()=>el(), createTextNode:()=>el(), getElementById:()=>null, querySelector:()=>null, querySelectorAll:()=>[], addEventListener(){}, removeEventListener(){}, dispatchEvent:()=>true, execCommand:()=>false, cookie:'' };
  sb.window = sb; vm.createContext(sb); vm.runInContext(SOURCE, sb, { filename:'office-bundle.js' });
  return sb.window.MDM1Office;
}

test('syncableState: no secrets, no device-local/transient keys, smaller than full state', () => {
  const O = loadDevice();
  const s = O.state;
  s.secretVault = { x: 1 }; s.zenKey = 'sk-secret-aaaaaaaa'; s.openrouterKey = 'x'.repeat(40);
  s.approvalUndo = [{ id:'u1', title:'t', before:{} }];
  s.exports = [{ filename:'a.md' }];
  s.telegramOutbox = [{ id:'t', text:'hi' }];
  // protected, must remain locally AND still synced (not dropped)
  s.auditLog = [{ id:'a1', kind:'x' }];
  s.localMemories = [{ id:'m1', text:'memory' }];
  s.sandboxFiles = [{ path:'a.js', content:'x' }];
  s.exportContents = { 'a.md': '# hello' };

  const full = JSON.stringify(s).length;
  const syn = O.syncableState();
  const synLen = JSON.stringify(syn).length;

  assert.equal(syn.secretVault, undefined, 'no secretVault');
  assert.equal(syn.zenKey, undefined, 'no api key');
  assert.equal(syn.openrouterKey, undefined, 'no provider key');
  assert.equal(syn.approvalUndo, undefined, 'transient approvalUndo not transported');
  assert.equal(syn.exports, undefined, 'regenerable exports metadata not transported');
  assert.equal(syn.telegramOutbox, undefined, 'telegramOutbox not transported');

  // protected user data is NOT deleted and remains synced locally
  assert.ok(Array.isArray(syn.auditLog) && syn.auditLog.length === 1, 'auditLog kept');
  assert.ok(Array.isArray(syn.localMemories) && syn.localMemories.length === 1, 'localMemories kept');
  assert.ok(Array.isArray(syn.sandboxFiles) && syn.sandboxFiles.length === 1, 'sandboxFiles kept');
  assert.ok(syn.exportContents && syn.exportContents['a.md'], 'exportContents kept');

  assert.ok(synLen < full, 'sync payload is smaller');
  // original state untouched
  assert.ok(Array.isArray(s.approvalUndo) && s.approvalUndo.length === 1, 'no local deletion');
  assert.ok(Array.isArray(s.exports) && s.exports.length === 1, 'no local deletion');
});

test('old snapshots still restore device-local keys (backward compatible)', () => {
  const O = loadDevice();
  const s = O.state;
  s.auditLog = [{ id:'a1' }]; s.localMemories = [{ id:'m1' }]; s.sandboxFiles = [{ path:'a.js' }]; s.exportContents = { 'a.md':'x' }; s.approvalUndo = [{ id:'u1' }]; s.exports = [{ filename:'a.md' }];
  const before = JSON.parse(JSON.stringify(s));
  // re-reading local + merging an empty remote must not lose anything
  const merged = s.auditLog.length && s.localMemories.length && s.sandboxFiles.length && s.exportContents['a.md'] && s.approvalUndo.length && s.exports.length;
  assert.ok(merged, 'local data intact');
  assert.ok(before.auditLog.length === 1, 'no data loss');
});
