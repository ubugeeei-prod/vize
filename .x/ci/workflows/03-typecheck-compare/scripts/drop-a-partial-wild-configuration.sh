#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-typecheck-compare/scripts/drop-a-partial-wild-configuration.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
sed -i -f "$VIZE_CI_FILES/drop-wild-rustflags.sed" "$HOME/.cargo/config.toml" || true
