const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

const core = fs.readFileSync('office/standalone-core.part.js', 'utf8');
const ui = fs.readFileSync('office/standalone-ui.part.js', 'utf8');
const auth = fs.readFileSync('office/office-auth.js', 'utf8');

const start = core.indexOf('var KEY_PROVIDERS');
const end = core.indexOf('function isReaAgentId');
assert.ok(start > 0 && end > start, 'key detection block found');
const ctx = {};
vm.runInNewContext(core.slice(start, end) + ';this.detect=detectKeyProvider;', ctx);
const detect = ctx.detect;

test('detects supported providers from the key prefix', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(detect('gsk_' + 'a'.repeat(30)))), { id: 'groq', label: 'Groq', field: 'groqKey', supported: true });
  assert.equal(detect('sk-or-v1-' + 'b'.repeat(30)).field, 'openrouterKey');
});

test('names unsupported providers instead of storing them in a wrong field', () => {
  /* Hugging Face and Anthropic have no engine path in Office, so their keys
     must never be written into some other provider's field. */
  for (const [key, id] of [['hf_' + 'c'.repeat(30), 'huggingface'], ['sk-ant-' + 'd'.repeat(30), 'anthropic']]) {
    const d = detect(key);
    assert.equal(d.id, id);
    assert.equal(d.supported, false);
    assert.equal(d.field, null);
  }
  /* Gemini and OpenAI are real engine providers: each key has its own field,
     so a pasted key lands where the engine actually reads it. */
  assert.deepEqual(JSON.parse(JSON.stringify(detect('AIza' + 'e'.repeat(35)))), { id: 'gemini', label: 'Google Gemini', field: 'geminiKey', supported: true });
  const openai = detect('sk-proj-' + 'f'.repeat(30));
  assert.equal(openai.id, 'openai');
  assert.equal(openai.field, 'openaiKey');
  assert.equal(openai.supported, true);
});

test('unknown, short or spaced input is not guessed', () => {
  assert.equal(detect(''), null);
  assert.equal(detect('short'), null);
  assert.equal(detect('abc def ghi jkl mno pqr stu'), null);
  assert.equal(detect('x'.repeat(40)), null);
});

test('a key typed while the vault is locked wins over the stored one on unlock', () => {
  const body = core.slice(core.indexOf('function unlockVault'));
  const stored = body.indexOf('merged[f] = data[f]');
  const typed = body.indexOf('merged[f] = secret(f)');
  assert.ok(stored > 0 && typed > stored, 'stored keys are merged first, typed keys last');
});

test('connect center is wired and Google always offers the account chooser', () => {
  assert.match(ui, /quickApiBtn'\);\s*if \(api\) api\.onclick = openConnectCenter;/);
  assert.match(ui, /btn\.onclick = openConnectCenter;/);
  assert.match(auth, /provider: 'google',\s*prompt: 'select_account'/);
});

const domain = fs.readFileSync('office/standalone-domain.part.js', 'utf8');
const ms = core.indexOf('var NON_CHAT_MODEL_RX');
const me = core.indexOf('function pickModel');
assert.ok(ms > 0 && me > ms, 'model filter block found');
const mctx = {};
vm.runInNewContext(core.slice(ms, me) + ';this.live=liveIds;this.talk=isTalkModelId;', mctx);

test('speech/TTS/guard models are never picked for chat roles', () => {
  const ids = ['canopylabs/orpheus-v1-english', 'whisper-large-v3', 'playai-tts', 'llama-guard-4', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'];
  assert.deepEqual(Array.from(mctx.live(ids)), ['openai/gpt-oss-20b', 'qwen/qwen3.8-27b']);
  assert.equal(mctx.talk('canopylabs/orpheus-v1-english'), false);
});

test('the older isChatModelId delegates to the shared filter instead of shadowing it', () => {
  assert.match(domain, /function isChatModelId\(id\)[\s\S]{0,200}isTalkModelId\(s\)/);
  assert.equal((core.match(/function isChatModelId/g) || []).length, 0);
});

test('connect center shows proven state and can test saved keys', () => {
  assert.match(ui, /id="ccTest"/);
  assert.match(ui, /providerChatHealth\[p\.id\]/);
  assert.match(ui, /var pool = ids\.filter\(isTalkModelId\)/);
});
