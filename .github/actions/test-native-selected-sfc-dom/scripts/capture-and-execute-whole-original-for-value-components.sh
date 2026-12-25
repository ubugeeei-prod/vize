#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-selected-sfc-dom/scripts/capture-and-execute-whole-original-for-value-components.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cargo test --locked --profile ci -p vize_compiler_sfc native_selected_setup::tests::original_for_value::six_whole_original_for_value_components_and_raw_maps_are_captured -- --exact
vp node --test tests/tooling/native-original-for-value-sfc-dom-reference.test.ts
test -s "$VIZE_NATIVE_ORIGINAL_FOR_VALUE_SFC_DOM_CAPTURE"
test -s "$VIZE_NATIVE_ORIGINAL_FOR_VALUE_SFC_DOM_RUNTIME_CAPTURE"
