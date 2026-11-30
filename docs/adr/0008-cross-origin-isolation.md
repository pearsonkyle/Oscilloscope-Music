# 0008. Cross-origin isolation and CSP

- Status: accepted
- Date: 2026-11-29

## Decision
- Vite dev and preview send COOP `same-origin` and COEP `require-corp`. Preview also sends a strict CSP.
- `apps/web/public/_headers` carries the same headers for Netlify and Cloudflare Pages.
- On hosts that cannot set headers (GitHub Pages), `coi-serviceworker` (MIT, copied from npm at build) reloads the page once under a service worker that adds them.
- The app detects missing isolation, warns in the console and the transport bar, and disables live audio. Silent preview still renders.

## Consequences
- Hugging Face model downloads must be CORS- and CORP-compatible under COEP. They could not be checked from the sandbox, so this needs a check on a real deployment.
