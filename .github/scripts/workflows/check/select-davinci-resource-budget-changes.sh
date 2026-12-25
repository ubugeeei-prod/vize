#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/check/select-davinci-resource-budget-changes.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
if ! git cat-file -e "${BASE_SHA}^{commit}"; then
  git fetch --no-tags --depth=1 origin "${BASE_SHA}"
fi
changed_paths="$(git diff --name-only --no-renames "${BASE_SHA}" "${GITHUB_SHA}" -- \
  ':(glob)**/plan/budgets.toml' \
  .x/commands/next/resource-budgets.rs \
  .github/scripts/workflows/check/no-resource-ceiling-is-loosened-against-the-base.sh \
  .github/scripts/workflows/check/select-davinci-resource-budget-changes.sh)"
if [[ -n "${changed_paths}" ]]; then
  echo "changed=true" >> "${GITHUB_OUTPUT}"
else
  echo "changed=false" >> "${GITHUB_OUTPUT}"
fi
