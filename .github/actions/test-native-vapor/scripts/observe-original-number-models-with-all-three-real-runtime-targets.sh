#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-vapor/scripts/observe-original-number-models-with-all-three-real-runtime-targets.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
model_number_l1_status=0
cargo test --locked --profile ci -p vize_ir_l1 --lib markup::htmlish::view::operand::model::tests::number:: -- --nocapture || model_number_l1_status=$?
model_number_l2_status=0
cargo test --locked --profile ci -p vize_ir_l2 --lib file::region::native::model::tests::number:: -- --nocapture || model_number_l2_status=$?
model_number_l3_status=0
cargo test --locked --profile ci -p vize_ir_l3 --test native_model_lazy native_model_number:: -- --nocapture || model_number_l3_status=$?
model_number_rust_status=0
cargo test --locked --profile ci -p vize_compiler_sfc --lib native_selected_setup::tests::original_input_model_number::three_original_number_models_retain_all_target_mode_attempts_before_verdict -- --exact --nocapture || model_number_rust_status=$?
model_number_dom_development_status=0
VIZE_NATIVE_MODEL_NUMBER_TARGET=dom NODE_ENV=development vp node --test tests/tooling/native-input-model-number-reference.test.ts || model_number_dom_development_status=$?
model_number_dom_production_status=0
VIZE_NATIVE_MODEL_NUMBER_TARGET=dom NODE_ENV=production vp node --test tests/tooling/native-input-model-number-reference.test.ts || model_number_dom_production_status=$?
model_number_ssr_development_status=0
VIZE_NATIVE_MODEL_NUMBER_TARGET=ssr NODE_ENV=development vp node --test tests/tooling/native-input-model-number-reference.test.ts || model_number_ssr_development_status=$?
model_number_ssr_production_status=0
VIZE_NATIVE_MODEL_NUMBER_TARGET=ssr NODE_ENV=production vp node --test tests/tooling/native-input-model-number-reference.test.ts || model_number_ssr_production_status=$?
model_number_vapor_development_status=0
VIZE_NATIVE_MODEL_NUMBER_TARGET=vapor NODE_ENV=development vp node --test tests/tooling/native-input-model-number-reference.test.ts || model_number_vapor_development_status=$?
model_number_vapor_production_status=0
VIZE_NATIVE_MODEL_NUMBER_TARGET=vapor NODE_ENV=production vp node --test tests/tooling/native-input-model-number-reference.test.ts || model_number_vapor_production_status=$?
printf '{"l1":%s,"l2":%s,"l3":%s,"rust":%s,"domDevelopment":%s,"domProduction":%s,"ssrDevelopment":%s,"ssrProduction":%s,"vaporDevelopment":%s,"vaporProduction":%s}\n' "$model_number_l1_status" "$model_number_l2_status" "$model_number_l3_status" "$model_number_rust_status" "$model_number_dom_development_status" "$model_number_dom_production_status" "$model_number_ssr_development_status" "$model_number_ssr_production_status" "$model_number_vapor_development_status" "$model_number_vapor_production_status" > "${VIZE_NATIVE_MODEL_NUMBER_CAPTURE}.statuses.json"
for status in "$model_number_l1_status" "$model_number_l2_status" "$model_number_l3_status" "$model_number_rust_status" "$model_number_dom_development_status" "$model_number_dom_production_status" "$model_number_ssr_development_status" "$model_number_ssr_production_status" "$model_number_vapor_development_status" "$model_number_vapor_production_status"; do
  test "$status" -eq 0
done
test -s "$VIZE_NATIVE_MODEL_NUMBER_CAPTURE"
for target in dom ssr vapor; do
  for mode in development production; do
    test -s "${VIZE_NATIVE_MODEL_NUMBER_PRIMARY_CAPTURE}.${target}.${mode}.json"
    test -s "${VIZE_NATIVE_MODEL_NUMBER_RUNTIME_CAPTURE}.${target}.${mode}.json"
  done
done
