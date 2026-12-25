#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/level-instruction-counts/verify-native-descriptor-compatibility.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cargo test --locked -p vize_ir_l1 --lib container::vue
cargo test --locked -p vize_compiler_sfc --lib parse::tests
