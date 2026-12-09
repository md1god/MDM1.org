/* MDM1 Assistant — CPU local inference worker (ONNX Runtime Web / WASM via
   Transformers.js). Used only after the visitor explicitly loads a CPU model.
   The library comes from jsDelivr and the weights from Hugging Face (then the
   browser cache); prompts and replies never leave the device. */
const LIB_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';

const CPU_MODELS = {
  'cpu-ar': { id: 'onnx-community/Qwen2.5-0.5B-Instruct', revision: '22942cb7d7ba4cc81bb4673549ca4d4614469b5e', dtype: 'q8', bytes: 520e6 },
  'cpu-en': { id: 'HuggingFaceTB/SmolLM2-135M-Instruct', revision: '12fd25f77366fa6b3b4b768ec3050bf629380bac', dtype: 'q8', bytes: 142e6 }
};
const MAX_INPUT_CHARS = 8000;
const MAX_OUTPUT_TOKENS = 256;
const ROLES = new Set(['system', 'user', 'assistant']);

let lib = null;
let tokenizer = null;
let model = null;
let loadedKey = null;
let stopper = null;

function errorText(error) {
  return String((error && error.message) || error || 'unknown error').slice(0, 400);
}

function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 32) throw new Error('invalid messages');
  let chars = 0;
  const clean = messages.map((message) => {
    const role = String(message && message.role || '');
    const content = String(message && message.content || '');
    if (!ROLES.has(role) || !content || content.includes('\0')) throw new Error('invalid message');
    chars += content.length;
    return { role, content };
  });
  if (chars > MAX_INPUT_CHARS) throw new Error('input exceeds local cap');
  return clean;
}

async function load(message) {
  const spec = CPU_MODELS[message.profile];
  if (!spec) throw new Error('model is not allowlisted');
  if (!lib) {
    lib = await import(LIB_URL);
    lib.env.allowRemoteModels = true;
    lib.env.allowLocalModels = false;
    lib.env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  }
  if (loadedKey === message.profile) return;
  await unload();
  const files = {};
  const progress_callback = (progress) => {
    if (!progress || progress.status !== 'progress' || !progress.total) return;
    files[progress.file] = [progress.loaded, progress.total];
    let loaded = 0;
    let total = 0;
    for (const key in files) { loaded += files[key][0]; total += files[key][1]; }
    total = Math.max(total, spec.bytes);
    self.postMessage({ type: 'progress', id: message.id, loaded, total, file: progress.file });
  };
  tokenizer = await lib.AutoTokenizer.from_pretrained(spec.id, { revision: spec.revision, progress_callback });
  model = await lib.AutoModelForCausalLM.from_pretrained(spec.id, { revision: spec.revision, device: 'wasm', dtype: spec.dtype, progress_callback });
  loadedKey = message.profile;
}

async function unload() {
  if (model && model.dispose) { try { await model.dispose(); } catch (_) {} }
  model = null; tokenizer = null; loadedKey = null;
}

async function generate(message) {
  if (!model || !tokenizer) throw new Error('model not loaded');
  const messages = validateMessages(message.messages);
  const maxTokens = Math.max(1, Math.min(Number(message.maxTokens) || 128, MAX_OUTPUT_TOKENS));
  const inputs = tokenizer.apply_chat_template(messages, { add_generation_prompt: true, return_dict: true });
  stopper = new lib.InterruptableStoppingCriteria();
  let text = '';
  const streamer = new lib.TextStreamer(tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (piece) => {
      text += piece;
      if (text.length > 8000) { stopper.interrupt(); return; }
      self.postMessage({ type: 'token', id: message.id, text: text.slice(-8000) });
    }
  });
  await model.generate({
    ...inputs,
    max_new_tokens: maxTokens,
    do_sample: false,
    repetition_penalty: 1.15,
    streamer,
    stopping_criteria: stopper
  });
  return { text: text.trim(), outputChars: text.length };
}

let queue = Promise.resolve();
self.onmessage = (event) => {
  const message = event.data || {};
  if (message.type === 'stop') { if (stopper) stopper.interrupt(); return; }
  queue = queue.then(async () => {
    try {
      if (message.type === 'load') { await load(message); self.postMessage({ type: 'done', id: message.id }); }
      else if (message.type === 'generate') { const result = await generate(message); self.postMessage({ type: 'done', id: message.id, result }); }
      else if (message.type === 'unload') { await unload(); self.postMessage({ type: 'done', id: message.id }); }
      else self.postMessage({ type: 'error', id: message.id, error: 'unsupported message' });
    } catch (error) {
      self.postMessage({ type: 'error', id: message.id, error: errorText(error) });
    }
  });
};
