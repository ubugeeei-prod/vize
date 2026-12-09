export const coreSource = "025171a5ac4b0b907aeea71cd0d989c6b3a7b8a6";
export const coreTree = "3604c4c1198c058df6855e8d01facb6fa20f61ab";
// This product child already owns all seven enforced helper registrations.
export const registryBaseSource = coreSource;
export const nodeVersion = "v24.14.0";
export const dataPrefix = "crates/vize/tests/fixtures/upstream_style";
// The reviewed product: every non-lock, non-observer path the workflow is
// triggered by. A current source qualifies only while these keep the exact
// bytes of `coreSource`; a directory entry ends with "/".
export const productPaths = [
  "crates/vize/Cargo.toml",
  "crates/vize/src/lib.rs",
  "crates/vize/src/upstream_style.rs",
  "crates/vize/src/upstream_style/",
  "crates/vize/examples/upstream_style_capture.rs",
  dataPrefix + "/",
  "davinci/vize_l1/src/container/vue/descriptor.rs",
  "davinci/vize_l1_to_l2/src/style.rs",
  "davinci/vize_l1_to_l2/src/style/",
] as const;
export const bundleSha256 = "ea36385c4fef39ceb6eba892f0c136c999583f38181e7ccb1ff18bf91ee71ae0";
export const inputsSha256 = "c8f2461d48f0c9608349ecf8ad4e1229ff287bef08815100fbcdc0a9b91acfe7";
export const npmLockSha256 = "64b27c8f414239bbdc6d34261a27b113b335535c34d1afcb8fefe0726bc984ee";
export const referenceInstall = "/private/tmp/vize-upstream-result-map-references-20261203";
export const project = "/tmp/vize-upstream-result-reference-project-20261203-03";
export const referencePhysicalProject =
  "/private/tmp/vize-upstream-result-reference-project-20261203-03";
export const locks = {
  "Cargo.lock": "f5e32ec84d6a26e639c71ed848aacf5eebfe68d78b54513b55fcd1cf40751a0a",
  "crates/vize_incremental/providers/graph/Cargo.lock":
    "7a77a529969c0fc5f4b955b13e6341a9f369a5eaa7f2ebb10e25bcf2f7de2a6a",
  "editors/zed/Cargo.lock": "8784f940e1f58e82e76e82efb46d40b5fcc92bf758a20c1ef1f2d13c1cf6c726",
  "tests/formal/creusot/Cargo.lock":
    "f94b15b96fc013efdac865255d8f35064ba2d5d255e3a010610d8bc5d777a274",
} as const;
// Resolved package counts of the current locks; the qualified Creusot helper keeps its historical counts.
export const metadataCounts = {
  "Cargo.lock": 496,
  "crates/vize_incremental/providers/graph/Cargo.lock": 203,
  "editors/zed/Cargo.lock": 86,
  "tests/formal/creusot/Cargo.lock": 44,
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
  "upstream_style::process::tests::private_response_keeps_provider_stdout_and_stderr_independent",
  "upstream_style::process::tests::live_writer_during_drain_obeys_capture_bound",
  "upstream_style::process::tests::selected_group_drain_cannot_extend_the_work_deadline",
  "upstream_style::process::tests::elapsed_setup_deadline_marks_timeout_without_inventing_a_child",
  "upstream_style::process::tests::late_direct_child_keeps_a_wait_owner_until_actual_reaping",
  "upstream_style::transport::tests::symlink_parent_traversal_selects_the_filesystem_project_with_a_virtual_leaf",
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
export const checkpointTests = [
  "checkpoint_tests::last_complete_checkpoint_survives_an_abandoned_partial_replacement",
] as const;
export const checkpointArgs = [
  "test",
  "--locked",
  "--profile",
  "ci-opt",
  "-p",
  "vize",
  "--example",
  "upstream_style_capture",
  "--features",
  "original-upstream-styles",
  "checkpoint_tests::",
] as const;
export const docNames = [
  "crates/vize/src/upstream_style.rs - upstream_style::evaluate (line 179)",
  "crates/vize/src/upstream_style.rs - upstream_style::evaluate (line 195)",
  "crates/vize/src/upstream_style.rs - upstream_style::EvaluatedStyle (line 140) - compile fail",
  "crates/vize/src/upstream_style.rs - upstream_style::EvaluatedStyle (line 145) - compile fail",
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
  runtimeTests: 15,
  atomicCheckpointTests: 1,
  publicPositiveDocs: 2,
  namedCompileFailExamples: 2,
  ignored: 0,
  pureProviderNodeControls: 5,
  ownedProcessNodeControls: 6,
  independentProviderDomainControls: 6,
  independentProviderDomainCases: 9,
  independentProviderDomainCompiledCases: 8,
  independentProviderDomainNativeErrorCases: 1,
  failedProviderEntryControls: 1,
  pureControllerNodeControls: 22,
  originalRequestTests: 5,
  independentProviderRows: 36,
  defaultFeaturesRetained: ["glyph", "maestro"],
  fullMetadataCounts: Object.values(metadataCounts),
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
