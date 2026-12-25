#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/typescript-provider-vsix/run-the-actual-installed-platform-extension.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
if [[ "$RUNNER_OS" == Linux ]]; then
  xvfb-run -a vp node language_tools/editors/vscode/test/run-typescript-provider-host.mjs
else
  vp node language_tools/editors/vscode/test/run-typescript-provider-host.mjs
fi
