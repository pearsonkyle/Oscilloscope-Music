# 0005. In-browser HTDemucs via demucs-web inside our worker

- Status: accepted
- Date: 2026-11-29

## Decision
- `packages/ml/src/stem-split.worker.ts` wraps `demucs-web`'s `DemucsProcessor` (MIT; STFT/iSTFT and segmenting already match the ONNX export) with `onnxruntime-web/webgpu`. It tries the `webgpu` EP first, then `wasm`, and reports which one ran.
- Model: `timcsy/demucs-web-onnx/htdemucs_embedded.onnx` (about 172 MB per its README). It is downloaded only after a consent dialog that shows the size, with streamed progress, then stored in the Cache API (`phosphor-models-v1`). A cached model skips the download text.
- Input is decoded and resampled to 44.1 kHz stereo on the main thread with OfflineAudioContext, then transferred to the worker. File checks: audio extension or MIME type, ≤ 200 MB, ≤ 15 min.
- ORT's WASM files are bundled by Vite and served same-origin, so COEP is satisfied without a CDN.

## Consequences
- Not timed yet: the sandbox that built Phase 0 cannot reach huggingface.co (proxy 403). `pnpm fixtures` writes a self-generated 4-minute 44.1 kHz track for timing on real machines.
- demucs-web's overlap window gives weight 0 to the first sample, so the first sample of each stem is silent. Patch upstream or fork if it is audible.
- OPFS caching (larger quotas on some browsers) is a possible follow-up. The Cache API works across all target browsers.
