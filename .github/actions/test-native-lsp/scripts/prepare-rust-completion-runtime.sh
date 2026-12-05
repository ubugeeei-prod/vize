#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/actions/test-native-lsp/scripts/prepare-rust-completion-runtime.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
node tools/support/github/vp-install.ts --filter vize-workspace --filter @vize/tools
test -f "$RUNNER_TEMP/native-lsp-provider/node_modules/vue/package.json"
if [[ ! -e playground/node_modules/vue && ! -e node_modules/vue ]]; then
  ln -s "$RUNNER_TEMP/native-lsp-provider/node_modules/vue" node_modules/vue
fi
node tools/support/compat/github/full-rust-runtime.ts
