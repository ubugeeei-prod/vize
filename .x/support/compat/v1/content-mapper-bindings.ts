import { existsSync } from "node:fs";
import path from "node:path";
import { realProjectBinding } from "./content-mapper-projects.ts";

/**
 * Green CI evidence bound to Content Mapper v1 obligations.
 *
 * A binding is not qualification. It records that every listed receipt passed
 * at one exact candidate source, so an obligation moves from "unbound" to
 * "bound". "complete" still needs the five-case receipts for the release
 * candidate. `.x/commands/release/verify-content-mapper-bindings.ts`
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

/** The names and commands of the bound commit, which its reports and logs hold. */
const PROTOCOL_TEST = "vize_canon batch::virtual_project::content_mapper::tests::protocol::";
const MAPPER_TEST = "vize commands::content_mapper::";
const CLI = "content_mapper_tsgo_cli::";

/**
 * One commit on main with a green Check run and a green Content Mapper
 * Conformance run. The merge queue is off, so the Check run is the
 * pull_request run of the commit's own PR; conformance was dispatched at the
 * same commit. Both keep their artifacts for 90 days.
 */
const CANDIDATE = "c6e6215128fb61301bdcd6a1cae74b2b49d71439";
const CHECK = {
  workflow: ".github/workflows/check.yml",
  runId: 48276386819,
  runAttempt: 1,
} as const;
const CONFORMANCE = {
  workflow: ".github/workflows/04-content-mapper-conformance.yml",
  runId: 48276385564,
  runAttempt: 1,
  job: "exact-tsgo-project",
  artifact: "content-mapper-owner-48276385564-1",
  digest: "sha256:c1669414cd32261acae20aa636abc94592bd9c7f21a347b4c5b6efe3123f252b",
} as const;

/**
 * A later commit on main that contains the undeclared-listener tests, with a
 * green Content Mapper Conformance run dispatched at it. Its receipts need no
 * Check run.
 */
const LISTENER_CANDIDATE = "7eddafbe4ba15ec468f9670189afaa17b0238bd1";
const LISTENER_CONFORMANCE = {
  workflow: ".github/workflows/04-content-mapper-conformance.yml",
  runId: 48512373271,
  runAttempt: 1,
  job: "exact-tsgo-project",
  artifact: "content-mapper-owner-48512373271-1",
  digest: "sha256:118db03b6ab48a9cab6d27567f4775cf28500ac1f3c83836ab6df9defb00b544",
} as const;

/** One upstream-host run with the Vue 2.7 dialect and directive ownership
 * regressions. Bind its Vue 3 cases to the same installed Vue as the run. */
const DIAGNOSTIC_CANDIDATE = "110ef0d224cb012638ded5eeca474a655143ecab";
const DIAGNOSTIC_CONFORMANCE = {
  workflow: ".github/workflows/04-content-mapper-conformance.yml",
  runId: 50474586745,
  runAttempt: 1,
  job: "exact-tsgo-project",
  artifact: "content-mapper-owner-50474586745-1",
  digest: "sha256:81184f2b022b4ebe3b6cc939587f834ff5bed8ea32c842549edecee1c6191fd7",
} as const;

function diagnosticHost(...cases: string[]): ContentMapperV1Receipt {
  return hostRun(DIAGNOSTIC_CONFORMANCE, cases, {
    VIZE_TEST_CONTENT_MAPPER_VUE: "/home/runner/_work/vize/vize/npm/cli/node_modules/vue",
  });
}

/** Cases run through the exact pinned tsgo Content Mapper host. */
function host(...cases: string[]): ContentMapperV1Receipt {
  return hostRun(CONFORMANCE, cases);
}

/** Cases run through the exact pinned tsgo host at the listener candidate. */
function listenerHost(...cases: string[]): ContentMapperV1Receipt {
  return hostRun(LISTENER_CONFORMANCE, cases);
}

function hostRun(
  run: Omit<ContentMapperV1Receipt, "steps" | "cases" | "log">,
  cases: string[],
  environment: Readonly<Record<string, string>> = {},
): ContentMapperV1Receipt {
  return {
    ...run,
    steps: ["Run standard project and declaration conformance"],
    cases: [],
    log: {
      command: "run-standard-project-and-declaration-conformance.sh",
      environment: { ...environment, [HOST_VARIABLE]: "/home/runner/_work/_temp/tsgo" },
      cases,
    },
  };
}

/** Cases that require the authenticated TypeScript beta host and fail without it. */
function betaHost(...cases: string[]): ContentMapperV1Receipt {
  return {
    ...CHECK,
    job: "PR source checks / Native runtime (canon)",
    steps: [],
    artifact: "test-cases-native-canon-1",
    digest: "sha256:ad852bc468215ce96ae81162af5750e4275cc277944868816ac9a32fc2fbf4cc",
    cases: cases.map((name) => `Native runtime cargo test (vize) › ${name}`),
    log: null,
  };
}

function cliCohort(...cases: string[]): ContentMapperV1Receipt {
  return {
    ...CHECK,
    job: "PR source checks / PR Rust workspace products / Rust tests (CLI and integrations)",
    steps: [],
    artifact: "test-cases-rust-cli-and-integrations-1",
    digest: "sha256:17c13802168d44f90a91ffaf22c387de02bb42113bcf84af63a96b11877bf5dd",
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
    candidateSource: CANDIDATE,
    receipts: [
      {
        ...CHECK,
        job: "PR source checks / PR Rust workspace products / Rust tests (Type checker)",
        steps: [],
        artifact: "test-cases-rust-typechecker-1",
        digest: "sha256:f83a4837d828129bbe4f3eff6bf1b54fdfe1fa3e7b3a3c6c43ffa826b40e9abb",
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
        ...CHECK,
        job: "PR source checks / PR JS packages / PR JS package tests (builders)",
        steps: ["Test content mapper capability launch on Bun"],
        artifact: "test-cases-js-builders-1",
        digest: "sha256:ad387f4767c75900dbb9ea03a4583f8e59a6385a74099dcf2a12d0c9f2c4646d",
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
    candidateSource: CANDIDATE,
    receipts: [
      host(
        `${CLI}project_contracts::aliases::path_import_and_template_aliases_resolve_through_the_project`,
      ),
    ],
  },
  {
    // `strictCssModules` on and off is the boundary; an unterminated module
    // block is the malformed edit.
    obligations: ["css-modules"],
    candidateSource: CANDIDATE,
    receipts: [
      host(
        `${CLI}project_contracts::css_modules::css_module_names_and_classes_keep_their_authored_contract`,
      ),
    ],
  },
  {
    // `checkJs` off is the boundary. Unclosed JSX elements and fragments are
    // reported as the same text in a plain module reports them.
    obligations: ["vue-sfc-jsx-tsx"],
    candidateSource: CANDIDATE,
    receipts: [
      host(
        `${CLI}project_contracts::jsx_scripts::jsx_and_tsx_scripts_keep_script_and_template_diagnostics`,
        `${CLI}script_syntax_isolation::script_syntax_errors_equal_the_same_text_in_a_module`,
        `${CLI}tsx_script_syntax::standard_tsgo_checks_ts_only_generic_arrows_and_assertions`,
        `${CLI}tsx_required_spread_keys::standard_tsgo_checks_required_props_through_spread_and_kebab_keys`,
        `${CLI}tsx_inline_union_spread::standard_tsgo_checks_inline_union_spreads_member_by_member`,
      ),
    ],
  },
  {
    // The pinned 2.7.16 types exercise setup and options components with both
    // line endings. The Vue 3 project checks model events and generic repairs.
    obligations: ["vue-lines"],
    candidateSource: DIAGNOSTIC_CANDIDATE,
    receipts: [
      diagnosticHost(
        `${CLI}vue27_dialect::a_vue27_project_is_checked_against_its_vue_types`,
        `${CLI}reported_model_events_11390_11391::original_model_event_maps_preserve_boundaries_and_payload_errors`,
        `${CLI}quoted_generic_parameters::quoted_generic_parameters_keep_complete_cli_and_official_host_packets_through_repairs`,
      ),
    ],
  },
  {
    // Parent ignore leaves a child error visible, skip hides the subtree,
    // and expect follows its own diagnostic across CLI and editor repairs.
    obligations: ["diagnostic-directives", "suppression-ownership"],
    candidateSource: DIAGNOSTIC_CANDIDATE,
    receipts: [
      diagnosticHost(
        "content_mapper_tsgo_directives::template_directives_suppress_and_report_through_standard_tsgo",
        "content_mapper_tsgo_directives::owners::parent_expect_keeps_child_visible_after_each_parent_repair",
        "content_mapper_tsgo_directives::owner_lsp::parent_expect_editor_repairs_preserve_whole_reports",
        `${CLI}directive_tables::directive_tables_keep_files_checked_and_hide_only_unmapped_scaffolding`,
      ),
    ],
  },
  {
    obligations: ["authored-packets-and-spans"],
    candidateSource: DIAGNOSTIC_CANDIDATE,
    receipts: [
      diagnosticHost(
        `${CLI}unicode_prop_bindings::standard_mapper_unicode_props_keep_complete_valid_invalid_repair_packets`,
        `${CLI}unicode_prop_bindings::native_projection_preserves_all_authored_unicode_mapping_boundaries`,
        `${CLI}incomplete_tags::standard_tsgo_pins_unfinished_template_diagnostics_and_restored_script_errors`,
        `${CLI}quoted_generic_parameters::quoted_generic_parameters_keep_complete_cli_and_official_host_packets_through_repairs`,
        "content_mapper_tsgo_directives::owners::parent_expect_keeps_child_visible_after_each_parent_repair",
      ),
    ],
  },
  {
    obligations: ["related-information"],
    candidateSource: DIAGNOSTIC_CANDIDATE,
    receipts: [
      diagnosticHost(
        `${CLI}project_contracts::related_information::related_information_names_authored_files_and_ranges`,
      ),
    ],
  },
  {
    // A script that does not parse is reported at its authored positions and
    // nowhere in generated code; a compile error and type errors are reported
    // together; unmapped scaffolding is the only thing a directive table hides.
    obligations: ["generated-file-filtering"],
    candidateSource: CANDIDATE,
    receipts: [
      host(
        `${CLI}script_syntax_isolation::script_syntax_errors_equal_the_same_text_in_a_module`,
        `${CLI}script_syntax_isolation::two_scripts_that_do_not_parse_are_both_reported`,
        `${CLI}semantic_compile_errors_12522::a_compile_error_reports_beside_every_type_error_of_the_project`,
        `${CLI}sfc_failure_isolation::a_failing_sfc_never_hides_an_unrelated_project_diagnostic`,
        `${CLI}sfc_failure_isolation::an_sfc_script_syntax_error_hides_only_what_a_module_syntax_error_hides`,
        `${CLI}directive_tables::directive_tables_keep_files_checked_and_hide_only_unmapped_scaffolding`,
      ),
    ],
  },
  {
    // Declared, open, computed and model event payloads keep their contracts.
    // A listener for an event the child does not declare leaves its handler
    // untyped (TS7006) and, under `strictTemplates`, is itself TS2353, also on
    // a child with no emits. Dropping and restoring the declaration is the
    // malformed edit and the repair.
    obligations: ["emits"],
    candidateSource: LISTENER_CANDIDATE,
    receipts: [
      listenerHost(
        `${CLI}setup_local_public_types::setup_local_emits_and_expose_types_keep_only_authored_errors`,
        `${CLI}reported_model_events_11390_11391::original_model_event_maps_preserve_boundaries_and_payload_errors`,
        `${CLI}dynamic_component_event_names::standard_tsgo_accepts_computed_component_event_names`,
        `${CLI}shared_helpers_performance::open_component_event_contracts::standard_tsgo_keeps_undeclared_component_events_open`,
        `${CLI}undeclared_component_listener::undeclared_component_listener_parameters_are_implicitly_any`,
        `${CLI}undeclared_component_listener::undeclared_component_listener_follows_the_child_declaration`,
        `${CLI}undeclared_component_listener::unknown_listener_follows_an_emitless_child_under_strict_templates`,
      ),
    ],
  },
  realProjectBinding,
  {
    // Measurement coverage only. The 0.921.0 pair has mixed p95 deltas.
    // A budget verdict and exact-candidate qualification are still outstanding.
    obligations: ["cold-warm-edit"],
    candidateSource: "c3ed5cfeac553d5aa23e9f6746f32b89649b1b6c",
    receipts: [
      {
        workflow: ".github/workflows/03-typecheck-compare.yml",
        runId: 50606941272,
        runAttempt: 1,
        job: "mapper-linux",
        artifact: "pair-linux",
        digest: "sha256:c1b1b49ec69f874fcf79d3c56cd27a1927b77e0a4283207c243a1a83e8ee0f85",
        steps: [
          "Run actions/download-artifact@3e5f45b2cfb9172054b4087a40e8e0b5a5461e7c",
          "Measure",
          "Run actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a",
        ],
        cases: [],
        log: null,
      },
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
