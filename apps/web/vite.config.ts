import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Cross-origin isolation for SharedArrayBuffer + threaded WASM (ONNX Runtime).
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

// Strict CSP for preview/production. connect-src allows https (user-chosen LLM / model
// endpoints, called directly from the browser) and the localhost MCP bridge / local LLMs.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self' https: ws://127.0.0.1:* ws://localhost:* http://127.0.0.1:* http://localhost:*",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

// Static hosts (GitHub Pages) can't send headers, so production builds also carry the CSP as a
// <meta> tag. frame-ancestors is ignored in <meta>; hosts that can set headers use _headers.
const cspMeta = (): Plugin => ({
  name: 'phosphor-csp-meta',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace(
      '<meta charset="UTF-8" />',
      `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp.replace("; frame-ancestors 'none'", '')}" />`,
    ),
});

// Project pages live under /<repo>/: build with PHOSPHOR_BASE=/Oscilloscope-Music/ (pnpm build:pages).
const base = process.env.PHOSPHOR_BASE ?? '/';
if (!/^\/([\w.-]+\/)*$/.test(base)) throw new Error(`PHOSPHOR_BASE must look like /path/, received ${base}`);

export default defineConfig({
  base,
  plugins: [react(), cspMeta()],
  server: { headers: isolation, port: 5173 },
  preview: { headers: { ...isolation, 'Content-Security-Policy': csp } },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 2000 },
});
