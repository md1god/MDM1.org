'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

/* The runtime part is evaluated in one IIFE in the browser. Here we load it
   with minimal globals and use only the pure helpers it publishes. */
global.CFG = { webllm: { moduleUrl: 'https://esm.run/@mlc-ai/web-llm' } };
global.settings = {};
global.window = global.window || {};
require(path.join(__dirname, '..', 'office', 'standalone-model.part.js'));
const u = global.window.MDM1LocalModelUtils;

const system = [
  'أنت تعمل داخل Core CEO. أجب بالعربية.',
  '=== قاعدة معرفة الشركة (المقتطفات الأكثر صلة بالطلب) ===',
  'ملف معرفة طويل جداً '.repeat(300),
  '=== ذاكرة محادثات ذات صلة ===',
  '- [2026-01-01] (المدير): ذكرى قديمة '.repeat(100),
  '=== الدور ===',
  'مدير مشاريع',
  '=== المهارات ===',
  'تخطيط',
  'تعليمات صارمة: لا تخترع بيانات.'
].join('\n');

test('knowledge and memory blocks are stripped from the local prompt', () => {
  const out = u.stripKnowledgeBlock(system);
  assert.equal(out.includes('قاعدة معرفة الشركة'), false);
  assert.equal(out.includes('ذاكرة محادثات ذات صلة'), false);
  assert.equal(out.includes('ملف معرفة طويل جداً'), false);
  assert.equal(out.includes('=== الدور ==='), true);
  assert.equal(out.includes('تعليمات صارمة'), true);
});

test('compact prompt stays under the ~1500-token character budget', () => {
  const messages = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: 'رسالة طويلة '.repeat(80) }));
  const compact = u.compactLocalPrompt(system, messages, 5600);
  assert.ok(compact.length <= 5800, `compact length ${compact.length} must stay near the budget`);
  assert.equal(compact.includes('قاعدة معرفة الشركة'), false);
  assert.ok(compact.endsWith('المساعد:'));
});

test('context-window errors are recognized for one short retry', () => {
  assert.equal(u.isContextSizeError({ name: 'ContextWindowSizeExceededError', message: 'too long' }), true);
  assert.equal(u.isContextSizeError({ message: 'context window size exceeded' }), true);
  assert.equal(u.isContextSizeError({ message: 'network down' }), false);
});

test('q4f32 is selected only when f16 is absent and the real ID exists', () => {
  const list = [
    { model_id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC' },
    { model_id: 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC' }
  ];
  const profile = { model: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', alt: 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC' };
  assert.equal(u.resolveLocalModel(profile, list, true), profile.model);
  assert.equal(u.resolveLocalModel(profile, list, false), profile.alt);
  assert.equal(u.resolveLocalModel(profile, [], false), profile.model);
  assert.equal(u.resolveLocalModel({ model: 'Invented-q4f32', alt: 'AlsoInvented-q4f32' }, list, false), 'Invented-q4f32');
});

test('hard blocks give actionable messages while weak devices are only warned', () => {
  const savedLocation = global.location;
  const savedWindow = global.window;
  try {
    global.location = { protocol: 'https:' };
    global.window = { isSecureContext: true, self: {}, top: {}, MDM1LocalModelUtils: u };
    assert.equal(u.localBlockReason(), "هذا المتصفح لا يدعم WebGPU — استخدم متصفحاً حديثاً على سطح مكتب، أو ابقَ في الوضع السريع الآمن.");
    global.window.navigator = { gpu: {}, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' };
    Object.defineProperty(global, 'navigator', { value: global.window.navigator, configurable: true });
    assert.equal(u.localBlockReason(), 'الصفحة داخل iframe — افتح https://mdm1.org/office/ في تبويب مستقل.');
    global.window.top = global.window.self;
    assert.equal(u.localBlockReason(), null);
    global.location = { protocol: 'file:' };
    assert.match(u.localBlockReason(), /file:\/\/.*mdm1\.org\/office/);
  } finally {
    global.location = savedLocation;
    global.window = savedWindow;
  }
});
