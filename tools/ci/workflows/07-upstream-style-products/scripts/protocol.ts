export const coreSource = "adbb59013437c0f8d85303576237eeb83e75ae30";
export const coreTree = "9a0fa7e1d0f12051194c104b64dc7d61f51d44e0";
export const registryBaseSource = "ec062b5343ba8ce917b3c621124f6516ae05a0cb";
export const nodeVersion = "v24.14.0";
export const dataPrefix = "crates/vize/tests/fixtures/upstream_style";
export const bundleSha256 = "ea36385c4fef39ceb6eba892f0c136c999583f38181e7ccb1ff18bf91ee71ae0";
export const inputsSha256 = "c8f2461d48f0c9608349ecf8ad4e1229ff287bef08815100fbcdc0a9b91acfe7";
export const npmLockSha256 = "64b27c8f414239bbdc6d34261a27b113b335535c34d1afcb8fefe0726bc984ee";
export const referenceInstall = "/private/tmp/vize-upstream-result-map-references-20261203";
export const project = "/tmp/vize-upstream-result-reference-project-20261203-03";
export const referencePhysicalProject =
  "/private/tmp/vize-upstream-result-reference-project-20261203-03";
export const locks = {
  "Cargo.lock": "422e9a586fb8a251840acdd6dc951151cd67a927b332989f9a90c3f137f80941",
  "crates/vize_incremental/providers/graph/Cargo.lock":
    "0e8634f13a4e6fa0d9b674df546b8bd159256364f4e33b63fd76f20ef4eab282",
  "editors/zed/Cargo.lock": "8784f940e1f58e82e76e82efb46d40b5fcc92bf758a20c1ef1f2d13c1cf6c726",
  "tests/formal/creusot/Cargo.lock":
    "f94b15b96fc013efdac865255d8f35064ba2d5d255e3a010610d8bc5d777a274",
} as const;
export const runtimeTests = [
  "upstream_style::tests::transport_start_failure_keeps_original_request_custody_without_provider_credit",
  "upstream_style::tests::actual_attempt_authority_rejects_identical_siblings_foreign_and_stale_versions",
  "upstream_style::tests::non_utf8_file_refuses_before_start_without_a_fabricated_process_status",
  "upstream_style::process::tests::nonzero_invalid_utf8_keeps_both_raw_streams_and_actual_status",
  "upstream_style::process::tests::finite_work_deadline_retains_partial_output_and_refuses_forced_cleanup",
  "upstream_style::process::tests::exit_zero_parent_with_inherited_live_writer_never_qualifies",
  "upstream_style::process::tests::live_capture_growth_refuses_before_deadline_and_retains_incomplete_prefixes",
  "upstream_style::process::tests::completed_exit_zero_oversized_snapshot_refuses_without_forced_cleanup",
  "upstream_style::process::tests::zero_work_budget_refuses_before_start",
] as const;
export const runtimeArgs = [
  "test",
  "--locked",
  "--profile",
  "ci-opt",
  "-p",
  "vize",
  "--lib",
  "--features",
  "original-upstream-styles",
  "upstream_style::",
] as const;
export const requestTests = [
  "style::preprocess_inputs::tests::all_four_upstream_inputs_keep_variables_mixins_interpolation_and_nesting_verbatim",
  "style::preprocess_inputs::tests::original_attributes_aliases_order_and_malformed_styles_are_request_facts",
  "style::preprocess_inputs::tests::upstream_responses_reject_siblings_foreign_identical_and_stale_source_versions",
  "style::preprocess_inputs::tests::opaque_external_and_duplicate_language_policies_remain_explicit",
  "style::preprocess_inputs::tests::binding_queries_keep_existing_original_file_spans_and_prefix_recovery",
] as const;
export const requestArgs = [
  "test",
  "--locked",
  "--profile",
  "ci-opt",
  "-p",
  "vize_l1_to_l2",
  "--lib",
  "--features",
  "original-style-bindings,vize_l1/independent-style-blocks",
  "style::preprocess_inputs::tests::",
] as const;
export const docArgs = [
  "test",
  "--locked",
  "--profile",
  "ci-opt",
  "-p",
  "vize",
  "--doc",
  "--features",
  "original-upstream-styles",
  "upstream_style::",
] as const;
export const docNames = [
  "crates/vize/src/upstream_style.rs - upstream_style::evaluate (line 170)",
  "crates/vize/src/upstream_style.rs - upstream_style::evaluate (line 186)",
  "crates/vize/src/upstream_style.rs - upstream_style::EvaluatedStyle (line 131) - compile fail",
  "crates/vize/src/upstream_style.rs - upstream_style::EvaluatedStyle (line 136) - compile fail",
] as const;
export const captureArgs = [
  "run",
  "--locked",
  "--profile",
  "ci-opt",
  "-p",
  "vize",
  "--example",
  "upstream_style_capture",
  "--features",
  "original-upstream-styles",
] as const;
export const planned = {
  nativeRows: 36,
  compiled: 32,
  domainErrors: 4,
  maps: 31,
  mapSources: 32,
  runtimeTests: 9,
  publicPositiveDocs: 2,
  namedCompileFailExamples: 2,
  ignored: 0,
  pureProviderNodeControls: 4,
  pureControllerNodeControls: 8,
  originalRequestTests: 5,
  independentProviderRows: 36,
  defaultFeaturesRetained: ["glyph", "maestro"],
  fullMetadataCounts: [497, 203, 86, 44],
  hardMinutes: 60,
  bootstrapMinutes: 6,
  workMinutes: 45,
  finalReadOnlyMinutes: 2,
  remainingArchiveMinutes: 7,
  posixOnly: true,
  universalDescendantClaim: false,
  firstB13Unchanged: true,
  producerSourceUnqualifiedBeforeHostedRun: true,
  defaultActivation: false,
  performanceQualified: false,
  batchCapableProducerAndWholeOldCliPerformanceBeforeDefaultActivation: true,
} as const;
