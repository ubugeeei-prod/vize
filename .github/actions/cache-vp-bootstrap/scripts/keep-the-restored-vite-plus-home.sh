#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/actions/cache-vp-bootstrap/scripts/keep-the-restored-vite-plus-home.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
# setup-vp 1.21 installs into the split ~/.local/share/vite-plus layout unless
# VP_HOME names a home, so it would download the Node.js and pnpm restored
# into ~/.vite-plus again. A job that chose its own home keeps it.
if [[ -z "${VP_HOME:-}" ]]; then
  printf 'VP_HOME=%s\n' "$HOME/.vite-plus" >> "$GITHUB_ENV"
fi
