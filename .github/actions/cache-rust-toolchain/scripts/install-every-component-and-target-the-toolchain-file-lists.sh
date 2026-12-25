#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/cache-rust-toolchain/scripts/install-every-component-and-target-the-toolchain-file-lists.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
# The lanes install the minimal profile and rustup adds the file's components
# and targets on top. The saved directory holds exactly that, without docs.
rustup toolchain install "$CHANNEL" --profile minimal --no-self-update
rustup toolchain install --no-self-update
rustup component list --installed --toolchain "$CHANNEL"
