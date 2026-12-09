'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const WORKER = fs.readFileSync(path.join(ROOT, 'js', 'assistant-cpu-worker.js'), 'utf8');
const ASSISTANT = fs.readFileSync(path.join(ROOT, 'js', 'assistant.js'), 'utf8');
const PAGE = fs.readFileSync(path.join(ROOT, 'assistant', 'index.html'), 'utf8');

const APPROVED_MODELS = [
  'onnx-community/Qwen2.5-0.5B-Instruct',
  'HuggingFaceTB/SmolLM2-135M-Instruct'
];

test('assistant CPU worker allowlists only the two documented local models', () => {
  for (const id of APPROVED_MODELS) assert.ok(WORKER.includes(id), id);
  const ids = [...WORKER.matchAll(/'((?:onnx-community|HuggingFaceTB)\/[^']+)'/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(ids)].sort(), [...APPROVED_MODELS].sort());
  assert.match(WORKER, /'cpu-ar'/);
  assert.match(WORKER, /'cpu-en'/);
  assert.match(WORKER, /if \(!spec\) throw new Error\('model is not allowlisted'\)/);
  assert.match(WORKER, /revision: '22942cb7d7ba4cc81bb4673549ca4d4614469b5e'/);
  assert.match(WORKER, /revision: '12fd25f77366fa6b3b4b768ec3050bf629380bac'/);
  assert.match(WORKER, /from_pretrained\(spec\.id, \{ revision: spec\.revision/);
  assert.match(WORKER, /from_pretrained\(spec\.id, \{ revision: spec\.revision, device: 'wasm'/);
});

test('assistant CPU worker loads a pinned library and never fetches prompts to a server', () => {
  assert.match(WORKER, /https:\/\/cdn\.jsdelivr\.net\/npm\/@huggingface\/transformers@3\.8\.1\/dist\/transformers\.min\.js/);
  assert.doesNotMatch(WORKER, /fetch\s*\(/);
  assert.doesNotMatch(WORKER, /\beval\s*\(|new Function\s*\(/);
  assert.match(WORKER, /lib\.env\.allowRemoteModels = true/);
  assert.match(WORKER, /lib\.env\.allowLocalModels = false/);
  assert.match(WORKER, /self\.postMessage/);
});

test('assistant CPU worker validates messages and caps input and output', () => {
  assert.match(WORKER, /const MAX_INPUT_CHARS = 8000/);
  assert.match(WORKER, /const MAX_OUTPUT_TOKENS = 256/);
  assert.match(WORKER, /const ROLES = new Set\(\['system', 'user', 'assistant'\]\)/);
  assert.match(WORKER, /if \(!Array\.isArray\(messages\) \|\| messages\.length === 0 \|\| messages\.length > 32\) throw new Error\('invalid messages'\)/);
  assert.match(WORKER, /if \(chars > MAX_INPUT_CHARS\) throw new Error\('input exceeds local cap'\)/);
  assert.match(WORKER, /Math\.max\(1, Math\.min\(Number\(message\.maxTokens\) \|\| 128, MAX_OUTPUT_TOKENS\)\)/);
  assert.match(WORKER, /do_sample: false/);
});

test('assistant page exposes CPU profiles but requires an explicit click before download', () => {
  assert.match(PAGE, /<option value="cpu-ar">/);
  assert.match(PAGE, /<option value="cpu-en">/);
  assert.match(PAGE, /520MB/);
  assert.match(PAGE, /140MB/);
  assert.match(PAGE, /SmolLM2 135M للإنجليزية فقط/);
  // Auto-load is limited to WebGPU profiles; CPU weights download only from the click handler.
  assert.match(ASSISTANT, /!CPU_PROFILES\[wanted\] && !state\.engine && \$\('#auto-load-model'\)\?\.checked/);
  assert.match(ASSISTANT, /\$\('#load-model-btn'\)\.addEventListener\('click', loadLocalModel\)/);
});

test('assistant checks for a real WebGPU adapter before loading WebGPU models', () => {
  assert.match(ASSISTANT, /const adapter = await navigator\.gpu\.requestAdapter\(\)/);
  assert.match(ASSISTANT, /if \(!adapter\)/);
  assert.match(ASSISTANT, /اختر نموذج CPU المحلي/);
});

test('assistant CPU path is local and adds no external prompt transfer', () => {
  assert.match(ASSISTANT, /const CPU_WORKER_URL = '\/js\/assistant-cpu-worker\.js\?v=local-cpu-20261209'/);
  assert.match(ASSISTANT, /new Worker\(CPU_WORKER_URL, \{ type: 'module' \}\)/);
  assert.match(ASSISTANT, /const askCpu = async \(messages, maxTokens = 160, timeoutMs = 120000\)/);
  assert.match(ASSISTANT, /state\.cpuWorker\.postMessage/);
  assert.match(ASSISTANT, /if \(state\.cpuReady\) return askCpu/);
  assert.doesNotMatch(WORKER, /localStorage|sessionStorage|indexedDB/i);
});

test('assistant can unload the CPU worker and warns about small-model quality', () => {
  assert.match(PAGE, /id="unload-model-btn"/);
  assert.match(ASSISTANT, /const unloadCpuModel = \(\) =>/);
  assert.match(ASSISTANT, /\$\('#unload-model-btn'\)\?\.addEventListener\('click', unloadCpuModel\)/);
  assert.match(ASSISTANT, /state\.cpuWorker\.terminate\(\)/);
  assert.match(ASSISTANT, /تم إيقاف النموذج المحلي وتحرير ذاكرة العامل/);
  assert.match(ASSISTANT, /نموذج صغير قد يخطئ؛ تحقق من المعلومات المهمة/);
  assert.match(ASSISTANT, /\$\('#unload-model-btn'\)\.hidden = false/);
});

test('assistant exposes generation stop and honest local failure/language notices', () => {
  assert.match(PAGE, /id="stop-generation-btn"/);
  assert.match(ASSISTANT, /\$\('#stop-generation-btn'\)\?\.addEventListener\('click'/);
  assert.match(ASSISTANT, /state\.cpuWorker\?\.postMessage\(\{ type: 'stop' \}\)/);
  assert.match(ASSISTANT, /if \(stop\) stop\.hidden = false/);
  assert.match(ASSISTANT, /if \(stop\) stop\.hidden = true/);
  assert.match(ASSISTANT, /const localNotice = lang =>/);
  assert.match(ASSISTANT, /النموذج المحلي المحمّل إنجليزي فقط؛ قد تكون الإجابة العربية ضعيفة/);
  assert.match(ASSISTANT, /تعذر إكمال توليد النموذج المحلي هذه المرة؛ عُرض بديل الوضع السريع/);
  assert.match(ASSISTANT, /state\.localFailure = true/);
  assert.match(ASSISTANT, /localNotice\(lang\)/);
});

test('assistant makes no consciousness, adoption or weight-update claim', () => {
  for (const text of [WORKER, ASSISTANT, PAGE]) {
    assert.doesNotMatch(text, /consciousness_claim\s*[:=]\s*true/i);
    assert.doesNotMatch(text, /weights_modified\s*[:=]\s*true/i);
    assert.doesNotMatch(text, /adoption\s*[:=]\s*true/i);
  }
  assert.doesNotMatch(WORKER, /backward\(|optimizer|save_pretrained|train\(/);
});
