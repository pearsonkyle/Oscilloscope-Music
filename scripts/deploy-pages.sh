#!/usr/bin/env bash
# Build the GitHub Pages site and push it to the gh-pages branch (branch-based Pages; no
# Actions workflow needed). Usage: pnpm deploy:pages
set -euo pipefail
cd "$(dirname "$0")/.."

sha=$(git rev-parse --short HEAD)
pnpm --filter @phosphor/web build:pages
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp -r apps/web/dist/. "$tmp/"
rm -f "$tmp"/assets/*.map   # keep the published branch small

cd "$tmp"
git init -q -b gh-pages
git add -A
git -c user.name="${GIT_AUTHOR_NAME:-phosphor-deploy}" -c user.email="${GIT_AUTHOR_EMAIL:-noreply@users.noreply.github.com}" \
  commit -q -m "Deploy PHOSPHOR web app from ${sha}"
git push -f "$(git -C "$OLDPWD" remote get-url origin)" gh-pages:gh-pages
echo "Pushed gh-pages (${sha}). Site: https://pearsonkyle.github.io/Oscilloscope-Music/"
