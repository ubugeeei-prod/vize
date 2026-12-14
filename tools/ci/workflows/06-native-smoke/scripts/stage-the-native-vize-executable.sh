#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/06-native-smoke/scripts/stage-the-native-vize-executable.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
cargo build --locked --release -p vize --features legacy
executable=target/release/vize
if [ -f target/release/vize.exe ]; then executable=target/release/vize.exe; fi
node tools/support/github/native-cli.ts stage-host npm/native "$executable" npm/cli
