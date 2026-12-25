#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-vapor/scripts/capture-original-trim-models-with-all-three-real-runtime-targets.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
model_trim_l1_status=0
cargo test --locked --profile ci -p vize_ir_l1 --lib markup::htmlish::view::operand::model::tests:: -- --nocapture || model_trim_l1_status=$?
model_trim_l2_status=0
cargo test --locked --profile ci -p vize_ir_l2 --lib file::region::native::model::tests:: -- --nocapture || model_trim_l2_status=$?
model_trim_l3_status=0
cargo test --locked --profile ci -p vize_ir_l3 --test native_model_trim -- --nocapture || model_trim_l3_status=$?
model_trim_rust_status=0
cargo test --locked --profile ci -p vize_compiler_sfc --test native_input_model_trim -- --nocapture || model_trim_rust_status=$?
model_trim_dom_development_status=0
VIZE_NATIVE_MODEL_TRIM_TARGET=dom NODE_ENV=development vp node --test tests/tooling/native-input-model-trim-reference.test.ts || model_trim_dom_development_status=$?
model_trim_dom_production_status=0
VIZE_NATIVE_MODEL_TRIM_TARGET=dom NODE_ENV=production vp node --test tests/tooling/native-input-model-trim-reference.test.ts || model_trim_dom_production_status=$?
model_trim_ssr_development_status=0
VIZE_NATIVE_MODEL_TRIM_TARGET=ssr NODE_ENV=development vp node --test tests/tooling/native-input-model-trim-reference.test.ts || model_trim_ssr_development_status=$?
model_trim_ssr_production_status=0
VIZE_NATIVE_MODEL_TRIM_TARGET=ssr NODE_ENV=production vp node --test tests/tooling/native-input-model-trim-reference.test.ts || model_trim_ssr_production_status=$?
model_trim_vapor_development_status=0
VIZE_NATIVE_MODEL_TRIM_TARGET=vapor NODE_ENV=development vp node --test tests/tooling/native-input-model-trim-reference.test.ts || model_trim_vapor_development_status=$?
model_trim_vapor_production_status=0
VIZE_NATIVE_MODEL_TRIM_TARGET=vapor NODE_ENV=production vp node --test tests/tooling/native-input-model-trim-reference.test.ts || model_trim_vapor_production_status=$?
printf '{"l1":%s,"l2":%s,"l3":%s,"rust":%s,"domDevelopment":%s,"domProduction":%s,"ssrDevelopment":%s,"ssrProduction":%s,"vaporDevelopment":%s,"vaporProduction":%s}\n' "$model_trim_l1_status" "$model_trim_l2_status" "$model_trim_l3_status" "$model_trim_rust_status" "$model_trim_dom_development_status" "$model_trim_dom_production_status" "$model_trim_ssr_development_status" "$model_trim_ssr_production_status" "$model_trim_vapor_development_status" "$model_trim_vapor_production_status" > "${VIZE_NATIVE_MODEL_TRIM_CAPTURE}.statuses.json"
test "$model_trim_l1_status" -eq 0
test "$model_trim_l2_status" -eq 0
test "$model_trim_l3_status" -eq 0
test "$model_trim_rust_status" -eq 0
test "$model_trim_dom_development_status" -eq 0
test "$model_trim_dom_production_status" -eq 0
test "$model_trim_ssr_development_status" -eq 0
test "$model_trim_ssr_production_status" -eq 0
test "$model_trim_vapor_development_status" -eq 0
test "$model_trim_vapor_production_status" -eq 0
test -s "$VIZE_NATIVE_MODEL_TRIM_CAPTURE"
for target in dom ssr vapor; do
  for mode in development production; do
    test -s "${VIZE_NATIVE_MODEL_TRIM_PRIMARY_CAPTURE}.${target}.${mode}.json"
    test -s "${VIZE_NATIVE_MODEL_TRIM_RUNTIME_CAPTURE}.${target}.${mode}.json"
  done
done
