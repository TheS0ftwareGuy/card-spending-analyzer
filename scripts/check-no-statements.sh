#!/usr/bin/env bash
# Stops bank/credit card statements and exports from reaching GitHub.
#   --staged  files about to be committed (pre-commit hook)
#   --all     every tracked file (GitHub Actions, before building)
#   --tree    every file git would track in this folder
set -euo pipefail
mode="${1:---staged}"
case "$mode" in
  --staged) files="$(git diff --cached --name-only --diff-filter=ACMR)" ;;
  --all)    files="$(git ls-files)" ;;
  --tree)   files="$(git ls-files; git ls-files --others --exclude-standard)" ;;
  *) echo "usage: $0 [--staged|--all|--tree]" >&2; exit 2 ;;
esac
pattern='\.(pdf|csv|tsv|ofx|qfx|qbo|qif|xls|xlsx|numbers)$|(^|/)(statements|private|exports)/|personal-cpi-basket[^/]*\.json$|card-analyzer-rules[^/]*\.json$|card-spending-summary[^/]*\.html$'
bad="$(printf '%s\n' "$files" | grep -Ei "$pattern" | grep -v '^test/fixtures/synthetic/' || true)"
if [ -n "$bad" ]; then
  echo "Blocked: these look like statements or exports and must not go to GitHub:" >&2
  printf '%s\n' "$bad" | sed 's/^/  /' >&2
  echo "Keep statements outside this folder, or in statements/ (ignored)." >&2
  exit 1
fi
