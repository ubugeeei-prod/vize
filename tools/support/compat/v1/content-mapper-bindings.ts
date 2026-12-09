import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Green CI evidence bound to Content Mapper v1 obligations.
 *
 * A binding is not qualification. It records that every listed receipt passed
 * at one exact candidate source, so an obligation moves from "unbound" to
 * "bound". "complete" still needs the five-case receipts for the release
 * candidate. `tools/commands/release/verify-content-mapper-bindings.ts`
 * re-checks each receipt against the GitHub run that produced it.
 */
export interface ContentMapperV1Receipt {
  /** Workflow file that produced the run. */
  workflow: string;
  runId: number;
  runAttempt: number;
  /** Exact job name in that run attempt; it must have succeeded. */
  job: string;
  /** Steps of that job that must have succeeded. */
  steps: readonly string[];
  /** Artifact uploaded by the run, with its GitHub artifact digest. */
  artifact: string;
  digest: string;
  /** Test cases that must be listed as "passed" in the artifact's test-cases JSON. */
  cases: readonly string[];
  /** One step's own log, for lanes whose artifact carries no test-cases JSON. */
  log: ContentMapperV1LogEvidence | null;
}

export interface ContentMapperV1LogEvidence {
  /** First line of the step's program, or the name of its sourced workflow script. */
  command: string;
  /** Variables the runner printed for the step, with their exact values. */
  environment: Readonly<Record<string, string>>;
  /** Test cases the step's test runner must report as passed. */
  cases: readonly string[];
}

export interface ContentMapperV1Binding {
  obligations: readonly string[];
  candidateSource: string;
  receipts: readonly ContentMapperV1Receipt[];
}

/** Tests that pass without running when no Content Mapper host is set. */
const HOST_TEST = /\b(?:content_mapper_tsgo_\w+|content_mapper_importer_scoped_packages)::/u;
const HOST_VARIABLE = "VIZE_TEST_CONTENT_MAPPER_TSGO";
/** Rust cohorts set no Content Mapper host. */
const HOSTLESS_ARTIFACT = /^test-cases-rust-/u;

const PROTOCOL_TEST = "vize_canon batch::virtual_project::content_mapper::tests::protocol::";
const MAPPER_TEST = "vize commands::content_mapper::";
const CLI = "content_mapper_tsgo_cli::";

/** One main commit with a green merge group and a green conformance run. */
const CANDIDATE = "571125939f48cfee02d11296c42ac315d5628499";
const MERGE_GROUP = {
  workflow: ".github/workflows/check.yml",
  runId: 46264227321,
  runAttempt: 1,
} as const;
const CONFORMANCE = {
  workflow: ".github/workflows/04-content-mapper-conformance.yml",
  runId: 46268086727,
  runAttempt: 1,
  job: "exact-tsgo-project",
  artifact: "content-mapper-owner-46268086727-1",
  digest: "sha256:435f1926d79ce037ce62b15cec5c35c110e24bbce63643e21ef6066d5aec37d4",
} as const;

/** A later main commit whose scheduled conformance run is green. */
const LATER_CANDIDATE = "e0489ebde616c1fc13ef11834c9c6424f6cbb42b";
const LATER_CONFORMANCE = {
  workflow: ".github/workflows/04-content-mapper-conformance.yml",
  runId: 48096654977,
  runAttempt: 1,
  job: "exact-tsgo-project",
  artifact: "content-mapper-owner-48096654977-1",
  digest: "sha256:6c25d3d8d1e08db8670e296dd7eccbc7ade505902906fed7e4da75b0f5eb8154",
} as const;

/** Cases run through the exact pinned tsgo Content Mapper host. */
function host(...cases: string[]): ContentMapperV1Receipt {
  return hostRun(CONFORMANCE, cases);
}

/** Cases run through the exact pinned tsgo host at the later candidate. */
function laterHost(...cases: string[]): ContentMapperV1Receipt {
  return hostRun(LATER_CONFORMANCE, cases);
}

function hostRun(
  run: typeof CONFORMANCE | typeof LATER_CONFORMANCE,
  cases: string[],
): ContentMapperV1Receipt {
  return {
    ...run,
    steps: ["Run standard project and declaration conformance"],
    cases: [],
    log: {
      command: "run-standard-project-and-declaration-conformance.sh",
      environment: { [HOST_VARIABLE]: "/home/runner/_work/_temp/tsgo" },
      cases,
    },
  };
}

/** Cases that require the authenticated TypeScript beta host and fail without it. */
function betaHost(...cases: string[]): ContentMapperV1Receipt {
  return {
    ...MERGE_GROUP,
    job: "PR source checks / Native runtime (canon)",
    steps: [],
    artifact: "test-cases-native-canon-1",
    digest: "sha256:11626eaed8eb192c4bb778ca625a89ea47834975ea8807954417fe15911ff321",
    cases: cases.map((name) => `Native runtime cargo test (vize) › ${name}`),
    log: null,
  };
}

function cliCohort(...cases: string[]): ContentMapperV1Receipt {
  return {
    ...MERGE_GROUP,
    job: "PR source checks / PR Rust workspace products / Rust tests (CLI and integrations)",
    steps: [],
    artifact: "test-cases-rust-cli-and-integrations-1",
    digest: "sha256:fed6d5b962d0b0ca914e75d9b36fd97bd73f41292792f6ec0c1691bf584e1662",
    cases,
    log: null,
  };
}

export const CONTENT_MAPPER_V1_BINDINGS: readonly ContentMapperV1Binding[] = [
  {
    // Every protocol feature: the Rust feature constants and masks match the
    // pinned upstream protocol shape.
    obligations: [
      "Hover",
      "SignatureHelp",
      "Completion",
      "Definition",
      "TypeDefinition",
      "Implementation",
      "References",
      "DocumentHighlights",
      "Rename",
      "CallHierarchy",
      "CodeActions",
      "Formatting",
      "InlayHints",
      "SemanticTokens",
      "FoldingRanges",
      "SelectionRanges",
      "LinkedEditing",
      "AutoInsert",
      "DocumentSymbols",
      "CodeLens",
    ],
    candidateSource: "9be6799ade47abf2a2e43de2dd540c8b44f8f92d",
    receipts: [
      {
        workflow: ".github/workflows/check.yml",
        runId: 46124973647,
        runAttempt: 1,
        job: "PR source checks / PR Rust workspace products / Rust tests (Type checker)",
        steps: [],
        artifact: "test-cases-rust-typechecker-1",
        digest: "sha256:a1b99ab89796745e8f55229f1d2a2b8462c88820560e4b5d6254feffdeb8b16c",
        cases: [
          `${PROTOCOL_TEST}protocol_v1_feature_constants_match_the_pinned_upstream_shape`,
          `${PROTOCOL_TEST}feature_masks_have_positive_and_negative_bit_oracles`,
          `${PROTOCOL_TEST}emits_protocol_v1_spans_with_honest_features_and_without_forbidden_overlaps`,
          `${PROTOCOL_TEST}transform_declares_its_virtual_extension_on_every_response`,
        ],
        log: null,
      },
    ],
  },
  {
    obligations: ["script-setup"],
    candidateSource: CANDIDATE,
    receipts: [
      host(
        `${CLI}props_binding::standard_tsgo_accepts_authored_props_setup_binding`,
        `${CLI}setup_local_public_types::setup_local_emits_and_expose_types_keep_only_authored_errors`,
        `${CLI}template_authored_bindings_13087::authored_template_bindings_resolve_under_the_content_mapper`,
        `${CLI}with_defaults_undefined_13179::standard_tsgo_accepts_undefined_with_defaults_under_exact_optional_property_types`,
      ),
    ],
  },
  {
    obligations: ["options-api"],
    candidateSource: CANDIDATE,
    receipts: [
      host(
        `${CLI}standard_tsgo_checks_vue_project_and_emits_consumable_declarations`,
        `${CLI}options_array_native_root_13113::standard_tsgo_types_options_array_emits_on_a_native_root_child`,
        `${CLI}registered_components_13111::registered_component_keys_are_known_and_typed_by_their_values`,
      ),
      cliCohort(
        `${MAPPER_TEST}tests::transform_honors_options_api_project_option`,
        `${MAPPER_TEST}tests::transform_defaults_options_api_on_for_absent_null_and_empty_options`,
      ),
    ],
  },
  {
    obligations: ["generics"],
    candidateSource: CANDIDATE,
    receipts: [
      host(
        `${CLI}reported_generic_components::reported_generic_slots_and_global_refs_keep_authored_members`,
        `${CLI}generic_constructor_slots::generic_constructor_slots_match_authored_member_diagnostics`,
        `${CLI}generic_slot_props_13239::standard_tsgo_types_generic_child_slot_props_inside_a_generic_parent`,
        `${CLI}library_generic_fallthrough_13021::standard_tsgo_keeps_strict_excess_properties_on_old_library_generics`,
        `${CLI}library_generic_fallthrough_13021::standard_tsgo_lets_undeclared_attributes_fall_through_old_library_generics`,
      ),
      betaHost(
        `${CLI}generic_component_cast_11966::standard_tsgo_accepts_generic_slots_and_emits_component_cast`,
      ),
    ],
  },
  {
    obligations: ["v-model"],
    candidateSource: CANDIDATE,
    receipts: [
      host(
        `${CLI}template_model_props::template_model_props_keep_only_authored_errors`,
        `${CLI}reported_model_props_11359::resolved_model_props_preserve_authored_contract_and_assignment_errors`,
      ),
    ],
  },
  {
    obligations: ["package-exports"],
    candidateSource: CANDIDATE,
    receipts: [
      host(
        `${CLI}shipped_declarations_12968::packaged_sfc_uses_its_declaration_without_hiding_consumer_errors`,
        `${CLI}npm_runtime_props_13238::standard_tsgo_types_template_props_from_declared_runtime_props`,
        `${CLI}workspace_runtime_props_13110::standard_tsgo_reads_runtime_props_from_workspace_packages`,
        "content_mapper_importer_scoped_packages::standard_tsgo_content_mapper_matches_duplicate_package_identities",
      ),
    ],
  },
  {
    obligations: ["project-references"],
    candidateSource: CANDIDATE,
    receipts: [
      host(
        "content_mapper_tsgo_package_references::standard_tsgo_builds_package_exported_vue_project_references",
        "content_mapper_tsgo_build::standard_tsgo_builds_vue_project_references_incrementally",
      ),
    ],
  },
  {
    obligations: ["nuxt-generated-types"],
    candidateSource: CANDIDATE,
    receipts: [
      host(
        `${CLI}nuxt_manifest_template_ref_13093::nuxt_import_manifests_type_dom_and_component_template_refs`,
        `${CLI}support::ambient_template_ref::reported_auto_imported_dom_and_component_refs_match_explicit_imports`,
      ),
      cliCohort(
        `${MAPPER_TEST}project_tests::directly_selected_nuxt_import_manifest_can_own_vue_template_ref`,
      ),
    ],
  },
  {
    obligations: ["independent-project-diagnostics"],
    candidateSource: CANDIDATE,
    receipts: [
      host(
        `${CLI}sfc_failure_isolation::a_failing_sfc_never_hides_an_unrelated_project_diagnostic`,
        `${CLI}sfc_failure_isolation::an_sfc_script_syntax_error_hides_only_what_a_module_syntax_error_hides`,
        `${CLI}semantic_compile_errors_12522::a_compile_error_reports_beside_every_type_error_of_the_project`,
        `${CLI}incomplete_tags::standard_tsgo_pins_unfinished_template_diagnostics_and_restored_script_errors`,
      ),
    ],
  },
  {
    obligations: ["monotonic-project-revision"],
    candidateSource: CANDIDATE,
    receipts: [
      cliCohort(
        `${MAPPER_TEST}project_revision_tests::every_transform_belongs_to_the_last_revision_opened_before_it`,
        `${MAPPER_TEST}project_tests::reopening_a_handle_replaces_its_settings`,
        `${MAPPER_TEST}project_tests::close_project_releases_the_handle`,
        `${MAPPER_TEST}project_tests::transform_requires_an_opened_project_handle`,
      ),
      host(
        "content_mapper_tsgo_watch::standard_tsgo_watch_revalidates_authored_vue_edits_and_repairs",
      ),
    ],
  },
  {
    obligations: ["slots"],
    candidateSource: CANDIDATE,
    receipts: [
      host(
        `${CLI}generic_constructor_slots::generic_constructor_slots_match_authored_member_diagnostics`,
        `${CLI}generic_slot_props_13239::standard_tsgo_types_generic_child_slot_props_inside_a_generic_parent`,
        `${CLI}standard_tsgo_resolves_setup_value_in_define_slots_type`,
      ),
      betaHost(
        `${CLI}replayed_pattern_duplicates::standard_tsgo_reports_each_replayed_pattern_diagnostic_once`,
      ),
    ],
  },
  {
    obligations: ["native-elements-events"],
    candidateSource: CANDIDATE,
    receipts: [
      host(
        `${CLI}shared_helpers_performance::open_component_event_contracts::standard_tsgo_keeps_undeclared_component_events_open`,
        `${CLI}options_array_native_root_13113::standard_tsgo_types_options_array_emits_on_a_native_root_child`,
        `${CLI}fallthrough_value_12458::standard_tsgo_reports_fallthrough_values_like_vize_check`,
        `${CLI}fallthrough_value_12458::relaxed_fallthrough_roots_report_wrong_values_once`,
      ),
    ],
  },
  {
    // Node serves the freshly installed package to the exact tsgo host. Bun
    // launches the same packaged entry.
    obligations: ["node-bun-hosts"],
    candidateSource: CANDIDATE,
    receipts: [
      {
        ...CONFORMANCE,
        steps: [
          "Build packed Content Mapper runtime",
          "Run standard tsgo through fresh-installed package tarballs",
        ],
        cases: [],
        log: null,
      },
      {
        ...MERGE_GROUP,
        job: "PR source checks / PR JS packages / PR JS package tests (builders)",
        steps: ["Test content mapper capability launch on Bun"],
        artifact: "test-cases-js-builders-1",
        digest: "sha256:5cdf2102a4f0070367a91aaab72fb4379b5ac3431bf5551a35ad8f7e33796e2d",
        cases: [],
        log: {
          command: "bun test npm/cli/tests/content-mapper-bun.test.ts",
          environment: {},
          cases: ["Bun preserves negotiated content mapper capability arguments"],
        },
      },
    ],
  },
  {
    // Each test checks a broken, a malformed and a repaired project with LF
    // and CRLF sources; the unmapped project is the boundary.
    obligations: ["aliases"],
    candidateSource: LATER_CANDIDATE,
    receipts: [
      laterHost(
        `${CLI}project_contracts::aliases::path_import_and_template_aliases_resolve_through_the_project`,
      ),
    ],
  },
  {
    // `strictCssModules` on and off is the boundary; an unterminated module
    // block is the malformed edit.
    obligations: ["css-modules"],
    candidateSource: LATER_CANDIDATE,
    receipts: [
      laterHost(
        `${CLI}project_contracts::css_modules::css_module_names_and_classes_keep_their_authored_contract`,
      ),
    ],
  },
  {
    // `checkJs` off is the boundary. Unclosed JSX elements and fragments are
    // reported as the same text in a plain module reports them.
    obligations: ["vue-sfc-jsx-tsx"],
    candidateSource: LATER_CANDIDATE,
    receipts: [
      laterHost(
        `${CLI}project_contracts::jsx_scripts::jsx_and_tsx_scripts_keep_script_and_template_diagnostics`,
        `${CLI}script_syntax_isolation::script_syntax_errors_equal_the_same_text_in_a_module`,
        `${CLI}tsx_script_syntax::standard_tsgo_checks_ts_only_generic_arrows_and_assertions`,
        `${CLI}tsx_required_spread_keys::standard_tsgo_checks_required_props_through_spread_and_kebab_keys`,
        `${CLI}tsx_inline_union_spread::standard_tsgo_checks_inline_union_spreads_member_by_member`,
      ),
    ],
  },
  {
    // A script that does not parse is reported at its authored positions and
    // nowhere in generated code; a compile error and type errors are reported
    // together; unmapped scaffolding is the only thing a directive table hides.
    obligations: ["generated-file-filtering"],
    candidateSource: LATER_CANDIDATE,
    receipts: [
      laterHost(
        `${CLI}script_syntax_isolation::script_syntax_errors_equal_the_same_text_in_a_module`,
        `${CLI}script_syntax_isolation::two_scripts_that_do_not_parse_are_both_reported`,
        `${CLI}semantic_compile_errors_12522::a_compile_error_reports_beside_every_type_error_of_the_project`,
        `${CLI}sfc_failure_isolation::a_failing_sfc_never_hides_an_unrelated_project_diagnostic`,
        `${CLI}sfc_failure_isolation::an_sfc_script_syntax_error_hides_only_what_a_module_syntax_error_hides`,
        `${CLI}directive_tables::directive_tables_keep_files_checked_and_hide_only_unmapped_scaffolding`,
      ),
    ],
  },
];

const SOURCE_SHA = /^[0-9a-f]{40}$/u;
const ARTIFACT_DIGEST = /^sha256:[0-9a-f]{64}$/u;

export function validateContentMapperV1Bindings(
  root: string,
  bindings: readonly ContentMapperV1Binding[],
  obligationIds: ReadonlySet<string>,
): Map<string, ContentMapperV1Binding> {
  const byObligation = new Map<string, ContentMapperV1Binding>();
  for (const binding of bindings) {
    if (!SOURCE_SHA.test(binding.candidateSource))
      throw new Error(`binding source ${binding.candidateSource} is not an exact commit`);
    if (binding.obligations.length === 0) throw new Error("binding names no obligation");
    if (binding.receipts.length === 0)
      throw new Error(`binding at ${binding.candidateSource} has no receipt`);
    for (const id of binding.obligations) {
      if (!obligationIds.has(id)) throw new Error(`binding names unknown obligation ${id}`);
      if (byObligation.has(id)) throw new Error(`obligation ${id} is bound twice`);
      byObligation.set(id, binding);
    }
    for (const receipt of binding.receipts) {
      const label = `${receipt.workflow}#${receipt.runId}`;
      if (!existsSync(path.join(root, receipt.workflow)))
        throw new Error(`${label}: workflow file does not exist`);
      if (!Number.isSafeInteger(receipt.runId) || receipt.runId <= 0)
        throw new Error(`${label}: run ID must be a positive integer`);
      if (!Number.isSafeInteger(receipt.runAttempt) || receipt.runAttempt <= 0)
        throw new Error(`${label}: run attempt must be a positive integer`);
      if (receipt.job.length === 0) throw new Error(`${label}: receipt names no job`);
      if (receipt.artifact.length === 0) throw new Error(`${label}: receipt names no artifact`);
      if (!ARTIFACT_DIGEST.test(receipt.digest))
        throw new Error(`${label}: artifact digest must be sha256:<64 hex>`);
      if (new Set(receipt.cases).size !== receipt.cases.length)
        throw new Error(`${label}: duplicate test case`);
      if (new Set(receipt.steps).size !== receipt.steps.length)
        throw new Error(`${label}: duplicate step`);
      validateExecution(label, receipt);
    }
  }
  return byObligation;
}

/** A receipt must name what ran, and a host test must have had its host. */
function validateExecution(label: string, receipt: ContentMapperV1Receipt): void {
  const { log } = receipt;
  if (receipt.steps.length === 0 && receipt.cases.length === 0 && log === null)
    throw new Error(`${label}: receipt names no step or test case`);
  if (HOSTLESS_ARTIFACT.test(receipt.artifact)) {
    const hostTest = receipt.cases.find((name) => HOST_TEST.test(name));
    if (hostTest) throw new Error(`${label}: ${hostTest} does not run without a host`);
  }
  if (log === null) return;
  if (log.command.length === 0) throw new Error(`${label}: step log names no command`);
  if (log.cases.length === 0) throw new Error(`${label}: step log names no test case`);
  if (new Set(log.cases).size !== log.cases.length)
    throw new Error(`${label}: duplicate test case in the step log`);
  if (!log.environment[HOST_VARIABLE] && log.cases.some((name) => HOST_TEST.test(name)))
    throw new Error(`${label}: step log host tests need ${HOST_VARIABLE}`);
}
