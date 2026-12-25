#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-selected-template/scripts/capture-and-execute-original-selected-template-modules.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
rm -f "$VIZE_L4_SELECTED_TEMPLATE_CAPTURE"
cargo test -p vize_compiler_emitter --profile ci --test native_selected_template complete_original_selected_templates_keep_custody_and_exact_output -- --exact
vp node .x/support/compat/next/selected-template-dom.ts "$VIZE_L4_SELECTED_TEMPLATE_CAPTURE"
