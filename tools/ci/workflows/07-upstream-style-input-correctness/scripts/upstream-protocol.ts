export const unitPrefix = "style::preprocess_inputs::tests::";
export const cliPrefix = "commands::build::runner::preprocess::original_inputs::";
export const unitTests = [
  "all_four_upstream_inputs_keep_variables_mixins_interpolation_and_nesting_verbatim",
  "original_attributes_aliases_order_and_malformed_styles_are_request_facts",
  "upstream_responses_reject_siblings_foreign_identical_and_stale_source_versions",
  "opaque_external_and_duplicate_language_policies_remain_explicit",
  "binding_queries_keep_existing_original_file_spans_and_prefix_recovery",
].map((name) => unitPrefix + name);
export const cliTests = [
  "original_requests_match_all_sixteen_current_cli_evaluation_inputs",
  "original_request_vectors_keep_aliases_plain_css_style_order_and_raw_errors",
  "observer_records_opaque_and_external_policy_without_activating_a_replacement",
].map((name) => cliPrefix + name);
export const commands = [
  {
    label: "unit-inputs",
    args: [
      "test",
      "--locked",
      "--profile",
      "ci-opt",
      "-p",
      "vize_l1_to_l2",
      "--lib",
      "--features",
      "original-style-bindings",
      unitPrefix,
    ],
    names: unitTests,
  },
  {
    label: "cli-inputs",
    args: [
      "test",
      "--locked",
      "--profile",
      "ci-opt",
      "-p",
      "vize",
      "--lib",
      "--features",
      "vize_l1_to_l2/original-style-bindings",
      cliPrefix,
    ],
    names: cliTests,
  },
] as const;
export const plannedCounts = {
  selectedUnitPasses: 5,
  selectedCliPasses: 3,
  selectedIgnored: 0,
  canonicalCasesPerPath: 16,
  unitPackets: 19,
  cliComparisonCases: 19,
  cliPolicyCases: 3,
  packets: 41,
  rawSourceCopies: 41,
  physicalTemporarySfcCases: 22,
  completeSerializedJobRowsCompared: 22,
  legacyPolicyJobRows: 3,
  optionalBindingLawRequired: true,
  unrelatedFilteredTestsUncredited: true,
  providerExecuted: false,
  sourceMapAssociationQualified: false,
  defaultChanged: false,
  performanceQualified: false,
  allProductInputGatesComplete: false,
} as const;
