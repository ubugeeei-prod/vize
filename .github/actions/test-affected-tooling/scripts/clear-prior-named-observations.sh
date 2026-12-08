#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/actions/test-affected-tooling/scripts/clear-prior-named-observations.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
rm -f -- target/differential/lsp-history-failures.json
rm -rf -- target/differential/lsp-virtual-workspace-folders \
  target/differential/lsp-admitted-linked-editing \
target/differential/lsp-pending-virtual-source \
  target/differential/template-ref-global-admission \
  target/differential/fallthrough-listener-inputs/template-ref-admission-global-* \
  target/differential/fallthrough-listener-inputs/css-module-absence
