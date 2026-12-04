/* MDM1 Office — CPU inference worker (ONNX Runtime Web / WASM via Transformers.js).
   Used only when WebGPU is unavailable. Runs fully inside this browser: the
   library comes from jsDelivr and the weights from Hugging Face (then cached);
   prompts and replies never leave the device. */
const LIB_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';

let lib = null;
let tokenizer = null;
let model = null;
let loadedId = null;
let stopper = null;

function errorText(e) {
  return String((e && e.message) || e || 'unknown error').slice(0, 400);
}

async function load(msg) {
  if (!lib) {
    lib = await import(LIB_URL);
    const localModels = new URL(self.location.href).searchParams.get('localModels') === '1';
    lib.env.allowLocalModels = localModels;
    if (localModels) {
      // CI serves the downloaded Hub snapshot locally; no remote fallback is allowed.
      lib.env.localModelPath = '/models/';
      lib.env.allowRemoteModels = false;
    } else {
      lib.env.allowRemoteModels = true;
    }
    // GitHub Pages sends no COOP/COEP headers, so SharedArrayBuffer is unavailable.
    lib.env.backends.onnx.wasm.numThreads = self.crossOriginIsolated
      ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  }
  if (loadedId === msg.model) return;
  await unload();
  const files = {};
  const progress_callback = (p) => {
    if (!p || p.status !== 'progress' || !p.total) return;
    files[p.file] = [p.loaded, p.total];
    let loaded = 0, total = 0;
    for (const k in files) { loaded += files[k][0]; total += files[k][1]; }
    // Small JSON files finish before the weights are announced; never report them as 100%.
    total = Math.max(total, msg.bytes || 0);
    self.postMessage({ type: 'progress', id: msg.id, loaded, total, file: p.file });
  };
  tokenizer = await lib.AutoTokenizer.from_pretrained(msg.model, { progress_callback });
  model = await lib.AutoModelForCausalLM.from_pretrained(msg.model, {
    device: 'wasm', dtype: msg.dtype, progress_callback
  });
  loadedId = msg.model;
}

async function unload() {
  if (model && model.dispose) { try { await model.dispose(); } catch (e) {} }
  model = null; tokenizer = null; loadedId = null;
}

async function generate(msg) {
  if (!model) throw new Error('model not loaded');
  const inputs = tokenizer.apply_chat_template(msg.messages, { add_generation_prompt: true, return_dict: true });
  stopper = new lib.InterruptableStoppingCriteria();
  let text = '';
  let tokens = 0;
  const streamer = new lib.TextStreamer(tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (piece) => { text += piece; self.postMessage({ type: 'token', id: msg.id, text, tokens }); },
    token_callback_function: () => { tokens += 1; }
  });
  await model.generate({
    ...inputs,
    max_new_tokens: msg.maxTokens || 128,
    do_sample: false,
    repetition_penalty: 1.15,
    streamer,
    stopping_criteria: stopper
  });
  const inputTokens = inputs.input_ids.dims[inputs.input_ids.dims.length - 1];
  return { text: text.trim(), inputTokens, outputTokens: tokens };
}

// Serialize work: one model, one generation at a time.
let queue = Promise.resolve();
self.onmessage = (event) => {
  const msg = event.data || {};
  if (msg.type === 'stop') { if (stopper) stopper.interrupt(); return; }
  queue = queue.then(async () => {
    try {
      if (msg.type === 'load') { await load(msg); self.postMessage({ type: 'done', id: msg.id }); }
      else if (msg.type === 'generate') {
        const out = await generate(msg);
        self.postMessage({ type: 'done', id: msg.id, result: out });
      }
    } catch (e) {
      self.postMessage({ type: 'error', id: msg.id, error: errorText(e) });
    }
  });
};
