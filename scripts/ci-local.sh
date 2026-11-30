#!/usr/bin/env bash
# Run every step of .github/workflows/ci.yml locally (no GitHub Actions minutes).
# Usage: pnpm ci:local            (uses installed Chrome if Playwright's Chromium is absent)
#        E2E_PAGES=1 pnpm ci:local  (also runs e2e against the GitHub Pages build)
set -euo pipefail
cd "$(dirname "$0")/.."

step() { printf '\n\033[1;32m== %s\033[0m\n' "$*"; }

step "web: install (frozen lockfile)";        pnpm install --frozen-lockfile
step "web: lint (eslint + import-x/no-cycle)"; pnpm lint
step "web: typecheck";                         pnpm typecheck
step "web: dependency-cruiser";                pnpm depcruise
step "web: versions in sync";                  pnpm version:check
step "web: unit tests";                        pnpm test

if [[ -z "${PW_CHANNEL:-}" ]] && ! pnpm exec playwright install chromium >/dev/null 2>&1; then
  echo "Playwright Chromium unavailable; using installed Chrome (PW_CHANNEL=chrome)"
  export PW_CHANNEL=chrome
fi
step "web: e2e (vite preview, real COOP/COEP)"; pnpm test:e2e
if [[ -n "${E2E_PAGES:-}" ]]; then
  step "web: e2e (GitHub Pages build, COI service worker)"; pnpm test:e2e:pages
fi

step "stems-hd: venv + install"
python3 -m venv services/stems-hd/.venv
services/stems-hd/.venv/bin/pip install -q -e 'services/stems-hd[dev]'
(
  cd services/stems-hd
  step "stems-hd: ruff check";        .venv/bin/ruff check .
  step "stems-hd: ruff format";       .venv/bin/ruff format --check .
  step "stems-hd: pytest tests/ -v";  .venv/bin/pytest tests/ -v
)
step "ALL CI STEPS PASSED"
