#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-selected-template-literals/scripts/capture-and-execute-original-selected-template-literal-modules.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cargo test -p vize_compiler_emitter --profile ci --test native_selected_template_output
cargo test -p vize_compiler_emitter --profile ci --doc targets::dom::output
rm -f "$VIZE_L4_SELECTED_LITERAL_CAPTURE"
cargo test -p vize_compiler_emitter --profile ci --test native_selected_template_literals original_modern_literals_keep_complete_module_map_and_projection_custody -- --exact
vp node .x/support/compat/next/selected-template-literals.ts "$VIZE_L4_SELECTED_LITERAL_CAPTURE"
