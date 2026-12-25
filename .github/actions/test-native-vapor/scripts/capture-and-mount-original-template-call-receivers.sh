#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-vapor/scripts/capture-and-mount-original-template-call-receivers.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cargo test --locked --profile ci -p vize_compiler_sfc --test vapor_template_call_receivers
test -s "$VIZE_NATIVE_VAPOR_TEMPLATE_CALL_CAPTURE"
vp node --test tests/tooling/vapor-template-call-runtime.test.ts
test -s "$VIZE_NATIVE_VAPOR_TEMPLATE_CALL_RUNTIME_CAPTURE"
