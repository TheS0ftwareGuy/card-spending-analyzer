#!/usr/bin/env bash
# Commit and push changes. Checks for statement files and runs the tests first.
# Usage: bash update.sh "what changed"
set -euo pipefail
cd "$(dirname "$0")"
MSG="${1:-Update card spending analyzer}"
bash scripts/check-no-statements.sh --tree
if command -v npm >/dev/null; then
  echo "Running tests…"
  { npm ci --silent >/dev/null 2>&1 && npm test --silent >/dev/null 2>&1; } || { echo "Tests failed, nothing was pushed. Run  npm test  to see why."; exit 1; }
fi
git add -A
bash scripts/check-no-statements.sh --staged
git diff --cached --quiet && { echo "Nothing new to commit."; } || git commit -qm "$MSG"
git push
echo "Pushed. GitHub tests and redeploys in about a minute: https://thes0ftwareguy.github.io/card-spending-analyzer/"
