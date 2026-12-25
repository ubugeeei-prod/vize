#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/typescript-provider-vsix/ensure-the-linux-virtual-display.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
if ! command -v xvfb-run >/dev/null 2>&1; then
  sudo apt-get update
  sudo apt-get install -y xvfb
fi
