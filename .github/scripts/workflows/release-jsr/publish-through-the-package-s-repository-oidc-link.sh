#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release-jsr/publish-through-the-package-s-repository-oidc-link.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
if node "$GITHUB_WORKSPACE/.x/support/release/jsr/package.ts" is-public "$JSR_PACKAGE" "${JSR_VERSION#v}"; then
  exit 0
fi
set +e
timeout --signal=INT --kill-after=30s 20m node "$GITHUB_WORKSPACE/.x/support/release/jsr/publish-with-fresh-provenance.ts" -- deno publish --config jsr.json
status=$?
set -e
if [[ $status -ne 0 && $status -ne 124 ]]; then
  exit "$status"
fi
