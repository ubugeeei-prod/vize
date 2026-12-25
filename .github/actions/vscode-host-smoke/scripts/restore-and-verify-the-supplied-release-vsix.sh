#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/vscode-host-smoke/scripts/restore-and-verify-the-supplied-release-vsix.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
test -f "$PREBUILT_VSIX"
mkdir -p language_tools/editors/vscode/dist
install -m 0644 "$PREBUILT_VSIX" language_tools/editors/vscode/dist/vize.vsix
cmp "$PREBUILT_VSIX" language_tools/editors/vscode/dist/vize.vsix
