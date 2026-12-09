# MDM1 Assistant

`index.html` is the assistant page; `../js/assistant.js` is its runtime and
`../js/assistant-cpu-worker.js` is the optional CPU local-model worker.

## Local model paths

- **WebGPU / WebLLM** (when a real GPU adapter exists): Qwen2.5-0.5B-Instruct,
  Qwen3-1.7B, Qwen2.5-Coder-0.5B, loaded only after the visitor acts.
- **CPU / WASM** (works without WebGPU): explicit opt-in only.
  - Arabic profile: `onnx-community/Qwen2.5-0.5B-Instruct`,
    revision `22942cb7d7ba4cc81bb4673549ca4d4614469b5e`, q8, ~520 MB.
  - English profile: `HuggingFaceTB/SmolLM2-135M-Instruct`,
    revision `12fd25f77366fa6b3b4b768ec3050bf629380bac`, q8, ~140 MB,
    English only.

CPU weights are downloaded only after the visitor presses «تشغيل النموذج
المحلي»; `auto-load` applies to WebGPU profiles only. The worker library comes
from jsDelivr and weights from Hugging Face, then the browser cache. Prompts and
replies never leave the device. The worker validates message roles, caps input
(8,000 chars), output (256 tokens) and stored text, uses greedy decoding, and
has no file, network-message, payment, publishing or weight-update tools.

## Honest limits

- Tested on a machine without a WebGPU adapter: SmolLM2 answered a simple
  English question correctly; Qwen produced Arabic text but gave incorrect
  details on a simple factual question.
- Small local models can be slow, wrong or incoherent. This is not a
  consciousness claim, not an adopted checkpoint and not continuous learning.
- Base `Qwen/Qwen2.5-0.5B-Instruct` is Apache-2.0 (verified model card and
  LICENSE); the `onnx-community` ONNX conversion repository declares no license
  in its model card, so its terms are **not** claimed as Apache-2.0.
  `HuggingFaceTB/SmolLM2-135M-Instruct` is Apache-2.0. Re-check both pinned
  revisions before redistribution. MDM1 dataset text has separate attribution
  (`Licensed source owned by OpenCode`).

## Tests

`tests/assistant-cpu-model.test.js` checks the allowlist, pinned revisions,
message/cap validation, explicit-download requirement, absence of prompt
upload, absence of weight-update or consciousness claims, and the real WebGPU
adapter check.
