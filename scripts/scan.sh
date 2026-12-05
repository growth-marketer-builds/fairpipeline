#!/usr/bin/env bash
# Blocks a push if the tracked files contain secrets or personal data, using patterns only.
# Optional: add words your own team never wants committed, such as client names, one per line, in an
# untracked .private-terms file.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
fail=0
allowed_email='363728141\+growth-marketer-builds@users\.noreply\.github\.com|noreply@anthropic\.com|[a-z0-9._-]+@example\.(com|org|net)'
files=$(git ls-files | grep -v -E '^(package-lock\.json|LICENSE)$' || true)

check() { # label, regex
  local hits
  hits=$(printf '%s\n' $files | xargs -r grep -n -I -E "$2" 2>/dev/null || true)
  if [ -n "$hits" ]; then echo "FAIL: $1"; echo "$hits" | head -20; fail=1; fi
}

emails=$(printf '%s\n' $files | xargs -r grep -n -I -o -E '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' 2>/dev/null | grep -v -E "$allowed_email" | grep -v -E '@(types|vitest|esbuild|anthropic-ai|modelcontextprotocol)/' || true)
if [ -n "$emails" ]; then echo "FAIL: email addresses"; echo "$emails" | head -20; fail=1; fi
check "private keys" '-----BEGIN [A-Z ]*PRIVATE KEY-----'
check "API keys or tokens" '(sk-ant-[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9]{32,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})'
check "UK phone numbers" '(\+44 ?7[0-9]{3}|\b07[0-9]{3}) ?[0-9]{3} ?[0-9]{3}\b'
check "US phone numbers" '\+1[ -]?\(?[2-9][0-9]{2}\)?[ -]?[0-9]{3}[ -]?[0-9]{4}\b'

# The owner's own pushes must carry only the owner's identity. Pull requests from others skip this (SCAN_AUTHORS=0).
if [ "${SCAN_AUTHORS:-1}" = "1" ]; then
  authors=$(git log --format='%an <%ae>%n%cn <%ce>' 2>/dev/null | sort -u | grep -v -E '^(growth-marketer-builds <363728141\+growth-marketer-builds@users\.noreply\.github\.com>|GitHub <noreply@github\.com>)$' || true)
  if [ -n "$authors" ]; then echo "FAIL: commit identities other than growth-marketer-builds"; echo "$authors"; fail=1; fi
fi

if [ -f .private-terms ]; then
  while IFS= read -r term; do
    [ -z "$term" ] && continue
    # Whole-word, case-insensitive, in tracked files and in every commit message.
    if git grep --cached -n -i -w -F -- "$term" >/dev/null 2>&1 || git log --format=%B 2>/dev/null | grep -q -i -w -F -- "$term"; then
      echo "FAIL: a private term from .private-terms was found"; fail=1
    fi
  done < .private-terms
fi

if [ "$fail" -ne 0 ]; then echo "Scan failed. Fix the items above before pushing."; exit 1; fi
echo "Scan passed: no secrets, personal emails, phone numbers or other identities found."
