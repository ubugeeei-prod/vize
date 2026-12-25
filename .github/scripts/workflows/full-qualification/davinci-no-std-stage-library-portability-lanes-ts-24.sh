#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/full-qualification/davinci-no-std-stage-library-portability-lanes-ts-24.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cargo build -p vize_shared_lib -p vize_ir_l1 -p vize_ir_l2 -p vize_ir_l3 -p vize_compiler_emitter -p vize_ir_l1_to_l2 -p vize_ir_l2_to_l3 --lib --target wasm32-wasip2 && cargo build -p vize_shared_lib -p vize_ir_l1 -p vize_ir_l2 -p vize_ir_l3 -p vize_compiler_emitter -p vize_ir_l1_to_l2 -p vize_ir_l2_to_l3 --lib --target wasm32-wasip2 --no-default-features
