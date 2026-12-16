#!/usr/bin/env bash
# One time: creates the GitHub repo, turns on GitHub Pages (built by GitHub Actions) and pushes.
# Usage: bash publish.sh            (public repo named card-spending-analyzer)
#        VISIBILITY=private bash publish.sh   (Pages on a private repo needs GitHub Pro)
set -euo pipefail
REPO="${1:-card-spending-analyzer}"
VIS="${VISIBILITY:-public}"
cd "$(dirname "$0")"
command -v git >/dev/null || { echo "git is missing: run  xcode-select --install  first"; exit 1; }

[ -d .git ] || git init -q -b main
# the GitHub Actions workflow ships as ci/pages.yml; put it where GitHub looks for it
if [ -f ci/pages.yml ]; then mkdir -p .github/workflows && mv ci/pages.yml .github/workflows/pages.yml && rmdir ci 2>/dev/null || true; fi
git config core.hooksPath .githooks
chmod +x .githooks/pre-commit scripts/check-no-statements.sh
bash scripts/check-no-statements.sh --tree
git add -A
bash scripts/check-no-statements.sh --staged
git diff --cached --quiet || git commit -qm "Card spending analyzer: runs in the browser, statements never leave it"

if ! command -v gh >/dev/null || ! gh auth status >/dev/null 2>&1; then
  cat <<MSG
The GitHub CLI isn't installed or signed in. Either:
  brew install gh && gh auth login     then run  bash publish.sh  again
or by hand:
  1. Create an empty repo named $REPO on github.com (no README).
  2. Repo Settings → Pages → Source: GitHub Actions.
  3. Here:  git remote add origin https://github.com/<your-username>/$REPO.git && git push -u origin main
MSG
  exit 0
fi

OWNER="$(gh api user -q .login)"
gh repo view "$OWNER/$REPO" >/dev/null 2>&1 || gh repo create "$OWNER/$REPO" "--$VIS" --description "Credit card spending analyzer that runs entirely in your browser; statements never leave your device"
gh api -X POST "repos/$OWNER/$REPO/pages" -f build_type=workflow >/dev/null 2>&1 \
  || gh api -X PUT "repos/$OWNER/$REPO/pages" -f build_type=workflow >/dev/null
git remote get-url origin >/dev/null 2>&1 || git remote add origin "https://github.com/$OWNER/$REPO.git"
git push -u origin main
echo
echo "Pushed to https://github.com/$OWNER/$REPO"
echo "GitHub is testing and building the site (about a minute). It will be at:"
gh api "repos/$OWNER/$REPO/pages" -q .html_url 2>/dev/null || echo "  https://$(echo "$OWNER" | tr '[:upper:]' '[:lower:]').github.io/$REPO/"
echo "Watch the build:  gh run watch -R $OWNER/$REPO"
