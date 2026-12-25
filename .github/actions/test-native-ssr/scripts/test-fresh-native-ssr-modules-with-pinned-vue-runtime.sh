#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-ssr/scripts/test-fresh-native-ssr-modules-with-pinned-vue-runtime.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cargo test --locked --profile ci -p vize_compiler_emitter --test native_ssr --test native_ssr_roles --test native_selected_ssr -- --nocapture
cargo test --locked --profile ci -p vize_compiler_jsx --test ssr -- --nocapture
cargo test --locked --profile ci -p vize_compiler_jsx --test falsy_and actual_values_updates_and_hydration_match_jsx_child_semantics -- --exact --nocapture
vp node --test tests/tooling/l4-native-ssr-reference.test.ts tests/tooling/l4-selected-ssr-reference.test.ts tests/tooling/native-ssr-static-class-reference.test.ts tests/tooling/jsx-runtime-slots-ssr.test.ts
NODE_ENV=production vp node --test tests/tooling/native-ssr-static-class-reference.test.ts
