#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/v1-supported-matrix/stage-vs-code.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
if ! command -v xvfb-run >/dev/null 2>&1; then
  sudo apt-get update -qq && sudo apt-get install -y --no-install-recommends xvfb xauth
fi
vp run --workspace-root test:vscode-extension:download
code=$(cd language_tools/editors/vscode && node test/download-vscode.mjs | sed -n -f "$GITHUB_WORKSPACE/.x/ci/workflows/03-vscode-startup/scripts/verified-editor-path.sed" | tail -1)
test -x "$code"
echo "CODE_EXE=$code" >> "$GITHUB_ENV"
