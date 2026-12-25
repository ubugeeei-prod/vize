// Actual native setup inputs qualify a source-built affected-PR capture.
// Prose/ledger replays do not. Protected merge groups remain unconditional.
export function nativeSetupCaptureRequired(paths) {
  const inputModel =
    /^(?:next\/l1\/src\/(?:dialect\/vue3\/operand(?:\.rs$|\/model\.rs$)|markup(?:\.rs$|\/htmlish(?:\.rs$|\/view(?:\.rs$|\/operand(?:\.rs$|\/model(?:\.rs$|\/))))))|next\/l2\/src\/(?:lang\/js\/model(?:\.rs$|\/)|artifact\/builder\/binding\/model\.rs$)|compiler\/sfc\/tests\/fixtures\/native_original_input_model_(?:inputs|sfc)_vue_3_5_35\.json$|tests\/tooling\/native-original-input-model-sfc-dom-reference\.test\.ts$|tests\/tooling\/support\/native-original-input-model-sfc-dom-(?:environment|primary|runtime)\.ts$)/;
  const rootIfInput =
    /^(?:next\/l1\/src\/markup\/htmlish\/view\/operand\/else_head(?:\.rs$|\/)|next\/l1_to_l2\/src\/native_file\/selected\/walk\.rs$|next\/l2\/src\/(?:lang\/js\/conditional(?:\.rs$|\/)|artifact\/builder(?:\.rs$|\/(?:close|native_if)\.rs$))|compiler\/sfc\/tests\/fixtures\/native_original_root_if_(?:(?:text|else(?:_(?:text|composite))?)_)?(?:inputs|sfc)_vue_3_5_35\.json$|tests\/tooling\/native-original-root-if(?:-(?:text|else(?:-(?:text|composite))?))?-sfc-dom-reference\.test\.ts$|tests\/tooling\/support\/native-original-root-if(?:-(?:text|else(?:-(?:text|composite))?))?-sfc-dom-runtime\.ts$|tests\/tooling\/support\/native-original-root-if-else-(?:text|composite)-sfc-dom-primary\.ts$)/;
  const staticClassInput =
    /^(?:next\/emitter\/(?:src\/targets(?:\.rs$|\/static_class\.rs$)|tests\/(?:native_dom_static_class\.rs$|fixtures\/native-dom-static-class-))|compiler\/sfc\/tests\/(?:native_selected_static_class\.rs$|fixtures\/native-selected-static-class-)|tests\/tooling\/native-(?:dom|selected)-static-class-reference\.test\.ts$)/;
  const selectedSfcInput =
    /^(?:compiler\/sfc\/src\/native_selected(?:\.rs$|\/)|compiler\/sfc\/tests\/fixtures\/native_selected_sfc_click_vue_3_5_35\.json$|tests\/tooling\/native-selected-sfc-dom-(?:reference|capture-workflow)\.test\.ts$|tests\/tooling\/support\/native-selected-sfc-dom-runtime\.ts$|\.github\/actions\/test-native-selected-sfc-dom\/action\.yml$)/;
  const localHandlerInput =
    /^(?:next\/l3\/src\/decision\/dom\/build\/handler(?:\.rs$|\/)|compiler\/sfc\/tests\/fixtures\/native_handler_local_sfc_click_vue_3_5_35\.json$|tests\/tooling\/native-handler-local-sfc-dom-(?:reference|capture-workflow)\.test\.ts$|tests\/tooling\/support\/native-handler-local-sfc-dom-runtime\.ts$|\.github\/actions\/test-native-handler-local-sfc-dom\/action\.yml$)/;
  const selectedSetupInput =
    /^(?:compiler\/sfc\/src\/native_selected_setup(?:\.rs$|\/)|compiler\/sfc\/tests\/fixtures\/(?:native_selected_setup_sfc|native_original_for_key_inputs|native_original_for(?:_(?:value|key|constant(?:_inherited)?))?_sfc)_vue_3_5_35\.json$|tests\/tooling\/native-(?:selected-setup|original-for(?:-(?:value|key|constant))?)-sfc-dom-(?:reference|capture-workflow)\.test\.ts$|tests\/tooling\/support\/(?:native-selected-setup-sfc-dom-runtime|native-original-for-(?:constant-sfc-dom-(?:runtime|processes|observation)|key-sfc-dom-runtime))\.ts$|next\/l3\/src\/decision\/template\/setup(?:\.rs$|\/))/;
  const nativeDomInput =
    /^next\/(?:l2\/src\/resolution(?:\.rs$|\/)|l3\/src\/decision\/dom(?:\.rs$|\/)|emitter\/src\/(?:targets\/dom(?:\.rs$|\/)|expr(?:\.rs$|\/)))/;
  return paths.some(
    (path) =>
      selectedSfcInput.test(path) ||
      inputModel.test(path) ||
      path === "next/l3/src/decision/model.rs" ||
      rootIfInput.test(path) ||
      path === "tests/tooling/support/native-static-class-primary.ts" ||
      staticClassInput.test(path) ||
      selectedSetupInput.test(path) ||
      nativeDomInput.test(path) ||
      localHandlerInput.test(path) ||
      /^(?:next\/l2\/src\/(?:file(?:\.rs|\/)|lang\/js\/file(?:\.rs|\/))|next\/l3\/src\/decision\/dom\/(?:vue(?:\.rs|\/)|build(?:\.rs|\/)|dependencies\.rs$)|next\/emitter\/src\/(?:module(?:\.rs|\/)|targets\/dom(?:\.rs$|\/(?:vue(?:\.rs|\/)|(?:for_head|expression|write)\.rs$))|expr\.rs$)|compiler\/sfc\/src\/native(?:\.rs|\/)|compiler\/sfc\/tests\/fixtures\/native_sfc_(?:(?:js|const|ts[^/]*)_setup_|ordinary_empty_)|tests\/tooling\/native-sfc-(?:(?:js|primitive|strict|annotation)-setup|ordinary-empty-reference\.test\.ts$)|tests\/tooling\/support\/native-sfc-(?:setup|ordinary)-reference\.ts$|\.x\/upstream\/forks\/oxc_parser\/src\/|\.github\/actions\/test-native-js-setup\/|\.x\/support\/compat\/github\/native-setup-capture\.mjs$)/.test(
        path,
      ),
  );
}

export function toolingChecksRequired(plan, paths) {
  return plan.tests.length > 0 || nativeSetupCaptureRequired(paths);
}
