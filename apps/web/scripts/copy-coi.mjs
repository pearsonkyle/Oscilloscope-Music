// Copy the COI service worker into public/ so static hosts that cannot set COOP/COEP
// headers still get cross-origin isolation. Output is gitignored.
import { cpSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
cpSync(path.join(here, '../node_modules/coi-serviceworker/coi-serviceworker.min.js'), path.join(here, '../public/coi-serviceworker.min.js'));
