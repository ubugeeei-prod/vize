// Source-built SSR proof follows the actual selected-owner/collector/writer
// inputs. Prose and generated ledger replays never substitute for that proof.
export function nativeSsrCaptureRequired(paths: readonly string[]): boolean {
  const inputModel =
    /^(?:next\/l3\/tests\/native_model_ssr\.rs$|compiler\/sfc\/tests\/fixtures\/native_original_input_model_(?:inputs|ssr_contexts|ssr_sfc)_vue_3_5_35\.json$|tests\/tooling\/native-original-input-model-sfc-ssr-reference\.test\.ts$|tests\/tooling\/support\/native-original-input-model-sfc-ssr-(?:boundary|primary|runtime)\.ts$)/;
  return paths.some(
    (path) =>
      inputModel.test(path) ||
      /^(?:shared\/shared_lib\/src\/|next\/l1\/src\/(?:container|markup|embed|surface|event|parse|build|dialect\/vue|lib\.rs$)|next\/l1_to_l2\/src\/native_file(?:\.rs|\/selected(?:_setup)?(?:\.rs|\/))|next\/l2\/src\/(?:artifact|file|op|scope|resolution|lang\/js|lib\.rs$)|next\/l3\/src\/decision\/(?:[^/]+\.rs$|build\/|policy\/|ssr(?:\.rs|\/))|next\/emitter\/src\/(?:write|runtime|expr(?:\.rs$|\/)|module(?:\.rs$|\/(?:imports|scope)\.rs$|\/setup(?:\.rs$|\/))|targets(?:\.rs$|\/(?:static_class\.rs$|ssr(?:\.rs|\/)))|lib\.rs$)|next\/l3\/tests\/native_(?:setup_ssr|ssr_receipt)\.rs$|next\/emitter\/tests\/(?:native_(?:ssr|selected_ssr)|fixtures\/native-(?:selected-)?ssr-)|compiler\/(?:jsx|ssr)\/src\/|compiler\/jsx\/tests\/(?:ssr|v_slots_forwarding|falsy_and)\.rs$|compiler\/sfc\/src\/(?:native_ssr(?:_setup)?(?:\.rs|\/)|lib\.rs$)|compiler\/sfc\/tests\/(?:native_scriptless(?:_setup)?_ssr(?:\.rs$|\/)|native_setup_ssr\/|fixtures\/(?:native-sfc-ssr-|native-scriptless-ssr-output(?:-v2)?\.json$|native-setup-ssr-|native_sfc_setup_ssr_sources\.json$))|tests\/tooling\/support\/jsx-falsy-and-runtime\.mjs$|tests\/tooling\/(?:(?:jsx-runtime-slots-ssr|l4-(?:native|selected)-ssr-reference|native-sfc-scriptless-ssr-reference|native-sfc-setup-ssr-(?:reference|direct-child-reference)|native-ssr-capture|native-ssr-static-class-reference)\.test\.(?:ts|mjs)$|support\/(?:native-sfc-(?:ssr-reference|setup-ssr-(?:reference|loader))|native-ssr-direct-child-successor)\.ts$)|\.x\/upstream\/forks\/oxc_parser\/src\/|\.github\/actions\/test-native-ssr\/|\.github\/workflows\/(?:check|pr-source-checks)\.yml$|\.x\/support\/compat\/github\/(?:native-ssr-capture\.(?:mjs|ts)|plan-tooling-tests\.mjs)$|(?:next\/[^/]+|shared\/shared_lib)\/Cargo\.toml$|compiler\/sfc\/Cargo\.toml$|Cargo\.(?:toml|lock)$|rust-toolchain\.toml$|pnpm-(?:lock\.yaml|workspace\.yaml)$|ui\/ui\/package\.json$)/.test(
        path,
      ),
  );
}
