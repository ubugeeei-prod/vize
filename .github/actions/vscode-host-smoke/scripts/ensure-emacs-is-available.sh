#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/vscode-host-smoke/scripts/ensure-emacs-is-available.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
if ! command -v emacs >/dev/null 2>&1; then
  vize-ci-apt-retry sudo apt-get update
  vize-ci-apt-retry sudo apt-get install -y emacs-nox
fi
