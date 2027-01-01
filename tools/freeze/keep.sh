#!/usr/bin/env bash
# Puts report/ on the freeze-results branch, under this run's number.
set -euo pipefail
NAME="$1"
URL="https://x-access-token:${GITHUB_TOKEN:-}@github.com/${GITHUB_REPOSITORY}"
TMP="$(mktemp -d)"
cd "$TMP"
AUTH=$(git -C "$GITHUB_WORKSPACE" config --get http.https://github.com/.extraheader || true)
git init -q .
git config user.name freeze-probe
git config user.email freeze-probe@users.noreply.github.com
git remote add origin "https://github.com/${GITHUB_REPOSITORY}"
[ -n "$AUTH" ] && git config http.https://github.com/.extraheader "$AUTH"
for try in 1 2 3 4; do
  if git fetch -q origin freeze-results 2>/dev/null; then git checkout -q -B freeze-results FETCH_HEAD; else git checkout -q --orphan freeze-results; fi
  mkdir -p "run-$GITHUB_RUN_NUMBER/$NAME"
  cp -r "$GITHUB_WORKSPACE/report/." "run-$GITHUB_RUN_NUMBER/$NAME/"
  git add -A
  git commit -qm "$NAME, run $GITHUB_RUN_NUMBER" || true
  git push -q origin HEAD:freeze-results && exit 0
  sleep 5
done
exit 1
