// Fails if versions drift: all workspace package.json files, the Python service's
// pyproject.toml and its __init__.__version__ must match the root version.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const root = JSON.parse(readFileSync('package.json', 'utf8')).version;
const errors = [];
for (const dir of ['apps', 'packages']) {
  for (const name of readdirSync(dir)) {
    const pkg = JSON.parse(readFileSync(path.join(dir, name, 'package.json'), 'utf8'));
    if (pkg.version !== root) errors.push(`${dir}/${name}: ${pkg.version} != ${root}`);
  }
}
const py = readFileSync('services/stems-hd/pyproject.toml', 'utf8').match(/^version\s*=\s*"([^"]+)"/m)?.[1];
const init = readFileSync('services/stems-hd/src/stems_hd/__init__.py', 'utf8').match(/__version__\s*=\s*"([^"]+)"/)?.[1];
if (py !== init) errors.push(`stems-hd pyproject ${py} != __init__ ${init}`);
if (py !== root) errors.push(`stems-hd ${py} != root ${root}`);
for (const [file, re] of [
  ['packages/mcp-server/src/server.ts', /SERVER_VERSION = '([^']+)'/],
]) {
  const v = readFileSync(file, 'utf8').match(re)?.[1];
  if (v !== root) errors.push(`${file}: ${v} != ${root}`);
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`versions OK: ${root}`);
