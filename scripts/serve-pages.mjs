// Serve apps/web/dist the way GitHub Pages does: under /Oscilloscope-Music/, with NO
// COOP/COEP/CSP headers, so the COI service worker and <meta> CSP are what's tested.
// Usage: node scripts/serve-pages.mjs [port]
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../apps/web/dist');
const base = '/Oscilloscope-Music/';
const port = Number(process.argv[2] ?? 4174);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.wasm': 'application/wasm', '.json': 'application/json', '.map': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
};

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/Oscilloscope-Music') return void res.writeHead(301, { Location: base }).end();
  if (!url.pathname.startsWith(base)) return void res.writeHead(404).end('not found');
  let rel = decodeURIComponent(url.pathname.slice(base.length)) || 'index.html';
  const file = path.resolve(root, rel);
  if (!file.startsWith(root + path.sep) && file !== root) return void res.writeHead(403).end();
  try {
    if (statSync(file).isDirectory()) rel = path.join(rel, 'index.html');
    const target = path.resolve(root, rel);
    const st = statSync(target);
    res.writeHead(200, { 'Content-Type': types[path.extname(target)] ?? 'application/octet-stream', 'Content-Length': st.size });
    createReadStream(target).pipe(res);
  } catch {
    res.writeHead(404).end('not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`GitHub Pages emulation: http://localhost:${port}${base}`));
