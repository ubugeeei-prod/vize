#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/06-native-smoke/scripts/stage-the-native-vize-executable.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
cargo build --locked --profile ci -p vize --features legacy
executable=target/ci/vize
if [ -f target/ci/vize.exe ]; then executable=target/ci/vize.exe; fi
node tools/support/github/native-cli.ts stage-host npm/native "$executable" npm/cli
