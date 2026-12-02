/** Source-pinned neutral-string correctness; this driver makes no performance claim. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cargoArtifacts, copyExecutable, executableArtifact, sha256 } from "./patina-profile-support.ts";

const BASE = "609a688ae09c01a52a3c2ffa22c2acef742691d1";
const HEAD = "63ffc4d77ab7ca994a9262e30048e1838a8091f4";
const HEAD_TREE = "6119b891afea84bfbbe068be1e17135242059159";
const POLICY_HEAD = "0a5f66d46751049532876ecf48665702285ce9ac";
const POLICY_PARENT = "7301c447d38f26f23e6f5d7c78c8d3c59114fa26";
const FINAL_POLICY_FILES = [
  "davinci/vize_l1_to_l2/src/lang/expression.rs",
  "davinci/vize_l1_to_l2/src/native_file/selected_scoped/tests.rs",
] as const;
const MECHANICAL_PARENT = "e8715badeda9000c2f8fa423927e0b1e960e72a6";
const MECHANICAL_IMPORT_FILES = [
  "davinci/vize_l0/tests/fact_demand/main.rs",
  "davinci/vize_l1_to_l2/tests/cfg_fact_group.rs",
  "davinci/vize_l1_to_l2/tests/cfg_native_coordinates.rs",
] as const;
const ALLOWED = [
  "davinci/vize_l0/src/config/document/tests.rs",
  "davinci/vize_l0/src/config/model/linter_rule_options/define_macros_order/tests.rs",
  "davinci/vize_l0/src/config/model/linter_rule_options/esquery/tests.rs",
  "davinci/vize_l0/src/config/model/linter_rule_options/v_bind_style.rs",
  "davinci/vize_l0/src/js_string.rs",
  "davinci/vize_l0/src/js_string/tests.rs",
  "davinci/vize_l0/src/ts_emit.rs",
  "davinci/vize_l0/tests/expression_guard_right_associative.rs",
  "davinci/vize_l0/tests/fact_demand/main.rs",
  "davinci/vize_l0/tests/hash_domains.rs",
  "davinci/vize_l0/tests/profile_allocation_thread_law.rs",
  "davinci/vize_l1_to_l2/src/dialect/vue/lower/frozen.rs",
  "davinci/vize_l1_to_l2/src/framework/vue/jsx.rs",
  "davinci/vize_l1_to_l2/src/framework/vue/jsx/quoted.rs",
  "davinci/vize_l1_to_l2/src/framework/vue/jsx/quoted/entities.rs",
  "davinci/vize_l1_to_l2/src/framework/vue/jsx/quoted/tests.rs",
  "davinci/vize_l1_to_l2/src/framework/vue/jsx/string_literal.rs",
  "davinci/vize_l1_to_l2/src/framework/vue/jsx/string_literal/tests.rs",
  "davinci/vize_l1_to_l2/src/lang/expression.rs",
  "davinci/vize_l1_to_l2/src/native_file/selected/tests.rs",
  "davinci/vize_l1_to_l2/src/native_file/selected_scoped/tests.rs",
  "davinci/vize_l1_to_l2/src/native_file/selected_setup/tests/refusal.rs",
  "davinci/vize_l1_to_l2/tests/attribute_name_roundtrip.rs",
  "davinci/vize_l1_to_l2/tests/cfg_decoded_coordinates.rs",
  "davinci/vize_l1_to_l2/tests/cfg_fact_group.rs",
  "davinci/vize_l1_to_l2/tests/cfg_native_coordinates.rs",
  "davinci/vize_l1_to_l2/tests/emit_comments.rs",
  "davinci/vize_l1_to_l2/tests/emit_prop_line_comments.rs",
  "davinci/vize_l1_to_l2/tests/if_facts_aliases.rs",
  "davinci/vize_l1_to_l2/tests/native_if_key_modes.rs",
  "davinci/vize_l1_to_l2/tests/pug_lowering.rs",
  "davinci/vize_l1_to_l2/tests/pug_lowering/include_cycles.rs",
  "davinci/vize_l1_to_l2/tests/pug_lowering/include_limits.rs",
  "davinci/vize_l1_to_l2/tests/vue_file/ordinary.rs",
  "docs/davinci/plan/storage-inventory.tsv"
] as const;
const ADVERSARIAL = [0xd800, 0xd800, 0xdc00, 0xdc00, 0xfffd, 0x0044, 0x0038, 0x0030, 0x0030];
interface RuntimeVector { id: string; units: number[]; literal: string }
interface RuntimeReceipt { vectors: number; codeUnits: number; rows: { id: string; units: number; literalSha256: string }[] }
interface TreeEntry { mode: string; type: string; blob: string; path: string }
interface CommandReceipt { label: string; argv: string[]; cwd: string; status: number | null; signal: string | null; error: string | null; stdoutSha256: string; stderrSha256: string; stdoutBytes: number; stderrBytes: number }
interface CapturedCommand { stdout: Uint8Array; stderr: Uint8Array; status: number | null; signal: string | null; error: string | null }
interface Focus { label: string; package: string; binary: string; filter: string; count: number; source: string }
const FOCUSED: Focus[] = [
  { label: "l0-js-string", package: "vize_l0", binary: "vize_l0", filter: "js_string::tests::", count: 5, source: "davinci/vize_l0/src/js_string/tests.rs" },
  { label: "jsx-quoted", package: "vize_l1_to_l2", binary: "vize_l1_to_l2", filter: "framework::vue::jsx::quoted::tests::", count: 7, source: "davinci/vize_l1_to_l2/src/framework/vue/jsx/quoted/tests.rs" },
  { label: "ordinary-js-literal", package: "vize_l1_to_l2", binary: "vize_l1_to_l2", filter: "framework::vue::jsx::string_literal::tests::", count: 7, source: "davinci/vize_l1_to_l2/src/framework/vue/jsx/string_literal/tests.rs" },
  { label: "l0-expression-guard", package: "vize_l0", binary: "expression_guard_right_associative", filter: "", count: 4, source: "davinci/vize_l0/tests/expression_guard_right_associative.rs" },
];
interface SourceTest { name: string; attributes: string[]; ignored: boolean; source: string }
interface AffectedSource { source: string; package: string; binary: string; prefix: string; tests: { name: string; ignored: boolean }[] }
const AFFECTED: AffectedSource[] = [
  {
    "source": "davinci/vize_l0/tests/expression_guard_right_associative.rs",
    "package": "vize_l0",
    "binary": "expression_guard_right_associative",
    "prefix": "",
    "tests": [
      {
        "name": "each_right_associative_operator_has_the_same_budget",
        "ignored": false
      },
      {
        "name": "the_budget_is_shared_across_operators_and_brackets",
        "ignored": false
      },
      {
        "name": "operators_that_do_not_recurse_are_not_counted",
        "ignored": false
      },
      {
        "name": "a_run_of_new_is_a_prefix_run",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l0/tests/hash_domains.rs",
    "package": "vize_l0",
    "binary": "hash_domains",
    "prefix": "",
    "tests": [
      {
        "name": "exact_v2_digests_match_fixed_preimages_and_real_producers",
        "ignored": false
      },
      {
        "name": "observe_pending_hash_domain_vectors",
        "ignored": true
      }
    ]
  },
  {
    "source": "davinci/vize_l0/tests/profile_allocation_thread_law.rs",
    "package": "vize_l0",
    "binary": "profile_allocation_thread_law",
    "prefix": "",
    "tests": [
      {
        "name": "overlapping_threads_keep_allocations_and_nested_self_costs_separate",
        "ignored": false
      },
      {
        "name": "normal_guard_preserves_its_send_contract",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l1_to_l2/tests/attribute_name_roundtrip.rs",
    "package": "vize_l1_to_l2",
    "binary": "integration",
    "prefix": "attribute_name_roundtrip::",
    "tests": [
      {
        "name": "attribute_name_roundtrip::recorded_attribute_input_retains_all_lowering_and_roundtrip_laws",
        "ignored": false
      },
      {
        "name": "attribute_name_roundtrip::recorded_newline_component_name_retains_all_lowering_laws",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l1_to_l2/tests/cfg_decoded_coordinates.rs",
    "package": "vize_l1_to_l2",
    "binary": "integration",
    "prefix": "cfg_decoded_coordinates::",
    "tests": [
      {
        "name": "cfg_decoded_coordinates::actual_native_and_compatibility_producers_agree_on_complete_encoded_expression_facts",
        "ignored": false
      },
      {
        "name": "cfg_decoded_coordinates::once_decoding_unknown_references_and_partial_entity_refusals_keep_original_geometry",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l1_to_l2/tests/cfg_native_coordinates.rs",
    "package": "vize_l1_to_l2",
    "binary": "integration",
    "prefix": "cfg_native_coordinates::",
    "tests": [
      {
        "name": "cfg_native_coordinates::native_retained_expressions_keep_full_facts_and_exact_authored_ranges",
        "ignored": false
      },
      {
        "name": "cfg_native_coordinates::native_later_expression_holes_remain_explicit_after_scoring_admitted_fragments",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l1_to_l2/tests/emit_comments.rs",
    "package": "vize_l1_to_l2",
    "binary": "integration",
    "prefix": "emit_comments::",
    "tests": [
      {
        "name": "emit_comments::ordinary_template_comments_emit_comment_vnodes_when_enabled",
        "ignored": false
      },
      {
        "name": "emit_comments::ordinary_template_comments_stay_dropped_by_default",
        "ignored": false
      },
      {
        "name": "emit_comments::in_tag_comments_are_parse_options_not_comment_vnodes",
        "ignored": false
      },
      {
        "name": "emit_comments::component_default_slots_preserve_comment_children_when_enabled",
        "ignored": false
      },
      {
        "name": "emit_comments::slot_outlet_fallbacks_preserve_comment_children_when_enabled",
        "ignored": false
      },
      {
        "name": "emit_comments::rendering_omits_annotations_while_surface_lowering_retains_their_custody",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l1_to_l2/tests/emit_prop_line_comments.rs",
    "package": "vize_l1_to_l2",
    "binary": "integration",
    "prefix": "emit_prop_line_comments::",
    "tests": [
      {
        "name": "emit_prop_line_comments::complete_original_n8n_template_keeps_the_legacy_module_bytes",
        "ignored": false
      },
      {
        "name": "emit_prop_line_comments::authored_prop_comments_keep_newline_bytes_and_safe_single_line_values",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l1_to_l2/tests/native_if_key_modes.rs",
    "package": "vize_l1_to_l2",
    "binary": "integration",
    "prefix": "native_if_key_modes::",
    "tests": [
      {
        "name": "native_if_key_modes::native_branch_keys_match_the_stock_default_and_prefix_verdicts",
        "ignored": false
      },
      {
        "name": "native_if_key_modes::conditional_slot_key_fallback_preserves_strict_native_refusal",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l1_to_l2/tests/pug_lowering.rs",
    "package": "vize_l1_to_l2",
    "binary": "integration",
    "prefix": "pug_lowering::",
    "tests": [
      {
        "name": "pug_lowering::every_matrix_fixture_derives_the_pinned_pug_html",
        "ignored": false
      },
      {
        "name": "pug_lowering::every_refused_fixture_reports_its_exact_diagnostics",
        "ignored": false
      },
      {
        "name": "pug_lowering::lowering_is_total_over_every_fixture_and_truncation",
        "ignored": false
      },
      {
        "name": "pug_lowering::derived_spans_map_back_to_authored_pug",
        "ignored": false
      },
      {
        "name": "pug_lowering::vue_lowering_diagnostics_arrive_in_pug_coordinates",
        "ignored": false
      },
      {
        "name": "pug_lowering::mixin_errors_land_on_the_construct_pug_rejects",
        "ignored": false
      },
      {
        "name": "pug_lowering::include_fixtures_derive_the_pinned_pug_html_and_report_their_files",
        "ignored": false
      },
      {
        "name": "pug_lowering::includes_without_a_reader_stay_refused",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l1_to_l2/tests/pug_lowering/include_limits.rs",
    "package": "vize_l1_to_l2",
    "binary": "integration",
    "prefix": "pug_lowering::include_limits::",
    "tests": [
      {
        "name": "pug_lowering::include_limits::acyclic_branching_graph_stops_before_a_4097th_read",
        "ignored": false
      },
      {
        "name": "pug_lowering::include_limits::cached_includes_have_an_independent_expansion_budget",
        "ignored": false
      },
      {
        "name": "pug_lowering::include_limits::cached_raw_files_cannot_multiply_output_past_sixteen_mib",
        "ignored": false
      },
      {
        "name": "pug_lowering::include_limits::absolute_paths_never_reach_the_host_reader",
        "ignored": false
      },
      {
        "name": "pug_lowering::include_limits::relative_parent_paths_still_reach_the_host_reader",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l1_to_l2/tests/vue_file/ordinary.rs",
    "package": "vize_l1_to_l2",
    "binary": "integration",
    "prefix": "vue_file::ordinary::",
    "tests": [
      {
        "name": "vue_file::ordinary::original_js_and_ts_empty_default_complete_with_directives_comments_and_zero_bindings",
        "ignored": false
      },
      {
        "name": "vue_file::ordinary::similar_options_families_keep_the_original_staged_issue_and_never_start_template",
        "ignored": false
      },
      {
        "name": "vue_file::ordinary::mixed_setup_never_resolves_the_ordinary_empty_default_options_issue",
        "ignored": false
      },
      {
        "name": "vue_file::ordinary::template_interruption_keeps_the_staged_options_issue_and_all_original_owners",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l0/src/config/document/tests.rs",
    "package": "vize_l0",
    "binary": "vize_l0",
    "prefix": "config::document::tests::",
    "tests": [
      {
        "name": "config::document::tests::formatter_entry_ignores_exclude_override_filters_from_discovery",
        "ignored": false
      },
      {
        "name": "config::document::tests::entry_override_presence_preserves_invalid_null_rejection",
        "ignored": false
      },
      {
        "name": "config::document::tests::formatter_exclusions_are_ordered_and_do_not_change_global_ignores",
        "ignored": false
      },
      {
        "name": "config::document::tests::document_retains_only_host_observed_dependency_paths",
        "ignored": false
      },
      {
        "name": "config::document::tests::document_projects_only_documented_compiler_whitespace_modes",
        "ignored": false
      },
      {
        "name": "config::document::tests::document_projects_compiler_ssr",
        "ignored": false
      },
      {
        "name": "config::document::tests::document_ignores_non_string_whitespace_without_losing_other_compiler_fields",
        "ignored": false
      },
      {
        "name": "config::document::tests::document_projects_aliases_and_editor_flags_without_host_state",
        "ignored": false
      },
      {
        "name": "config::document::tests::document_retains_declaration_order_and_entry_base_paths",
        "ignored": false
      },
      {
        "name": "config::document::tests::document_projects_compiler_entries_in_declaration_order",
        "ignored": false
      },
      {
        "name": "config::document::tests::formatter_preset_assigns_options_that_the_config_does_not_write",
        "ignored": false
      },
      {
        "name": "config::document::tests::formatter_profile_falls_back_to_the_legacy_alias_and_refuses_unknown_presets",
        "ignored": false
      },
      {
        "name": "config::document::tests::compact_formatter_preset_is_typed_and_authored_options_win",
        "ignored": false
      },
      {
        "name": "config::document::tests::documentation_formatter_preset_is_typed_and_authored_options_win",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l0/src/config/model/linter_rule_options/define_macros_order/tests.rs",
    "package": "vize_l0",
    "binary": "vize_l0",
    "prefix": "config::model::linter_rule_options::define_macros_order::tests::",
    "tests": [
      {
        "name": "config::model::linter_rule_options::define_macros_order::tests::expose_last_defaults_and_old_serialization_are_preserved",
        "ignored": false
      },
      {
        "name": "config::model::linter_rule_options::define_macros_order::tests::supported_boolean_does_not_admit_unknown_keys_bad_types_or_conflicting_order",
        "ignored": false
      },
      {
        "name": "config::model::linter_rule_options::define_macros_order::tests::define_macros_order_options_validate_and_merge",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l0/src/config/model/linter_rule_options/esquery/tests.rs",
    "package": "vize_l0",
    "binary": "vize_l0",
    "prefix": "config::model::linter_rule_options::esquery::tests::",
    "tests": [
      {
        "name": "config::model::linter_rule_options::esquery::tests::parses_the_supported_subset",
        "ignored": false
      },
      {
        "name": "config::model::linter_rule_options::esquery::tests::builds_relations_left_to_right",
        "ignored": false
      },
      {
        "name": "config::model::linter_rule_options::esquery::tests::anchors_relative_has_arguments_at_the_subject",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l0/src/config/model/linter_rule_options/v_bind_style.rs",
    "package": "vize_l0",
    "binary": "vize_l0",
    "prefix": "config::model::linter_rule_options::v_bind_style::tests::",
    "tests": [
      {
        "name": "config::model::linter_rule_options::v_bind_style::tests::the_style_and_the_upstream_tuple_are_read",
        "ignored": false
      },
      {
        "name": "config::model::linter_rule_options::v_bind_style::tests::a_tagged_style_object_requires_exactly_one_key",
        "ignored": false
      },
      {
        "name": "config::model::linter_rule_options::v_bind_style::tests::invalid_style_strings_keep_the_original_enum_error_position",
        "ignored": false
      },
      {
        "name": "config::model::linter_rule_options::v_bind_style::tests::every_accepted_shape_serializes_back_to_itself",
        "ignored": false
      },
      {
        "name": "config::model::linter_rule_options::v_bind_style::tests::a_refused_style_is_located_at_its_authored_value",
        "ignored": false
      },
      {
        "name": "config::model::linter_rule_options::v_bind_style::tests::a_later_layer_replaces_the_whole_option",
        "ignored": false
      },
      {
        "name": "config::model::linter_rule_options::v_bind_style::tests::shapes_outside_the_string_and_the_tuple_are_refused",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l0/src/ts_emit.rs",
    "package": "vize_l0",
    "binary": "vize_l0",
    "prefix": "ts_emit::tests::",
    "tests": [
      {
        "name": "ts_emit::tests::static_text_braces_and_dollars_stay_literal",
        "ignored": false
      },
      {
        "name": "ts_emit::tests::integers_skip_the_formatter",
        "ignored": false
      },
      {
        "name": "ts_emit::tests::ts_tokens_print_a_slot_alias",
        "ignored": false
      },
      {
        "name": "ts_emit::tests::display_hole_is_the_slow_path",
        "ignored": false
      },
      {
        "name": "ts_emit::tests::hole_lengths_match_the_written_bytes",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l1_to_l2/src/dialect/vue/lower/frozen.rs",
    "package": "vize_l1_to_l2",
    "binary": "vize_l1_to_l2",
    "prefix": "lower::frozen::tests::",
    "tests": [
      {
        "name": "lower::frozen::tests::absent_and_explicit_empty_custody_have_distinct_contracts",
        "ignored": false
      },
      {
        "name": "lower::frozen::tests::complete_opening_membership_changes_only_the_explicit_owner",
        "ignored": false
      },
      {
        "name": "lower::frozen::tests::foreign_whole_block_and_nonzero_blocks_refuse_without_tree_mutation",
        "ignored": false
      },
      {
        "name": "lower::frozen::tests::duplicate_overlapping_out_of_bounds_and_non_frozen_spans_refuse",
        "ignored": false
      },
      {
        "name": "lower::frozen::tests::non_pre_opening_custody_is_not_an_arbitrary_literal_permission",
        "ignored": false
      },
      {
        "name": "lower::frozen::tests::explicit_utf8_boundary_and_extra_nonopening_ranges_refuse",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l1_to_l2/src/native_file/selected/tests.rs",
    "package": "vize_l1_to_l2",
    "binary": "vize_l1_to_l2",
    "prefix": "native_file::selected::tests::",
    "tests": [
      {
        "name": "native_file::selected::tests::whole_original_descriptor_and_handler_file_survive_movement_with_full_source",
        "ignored": false
      },
      {
        "name": "native_file::selected::tests::equal_text_foreign_descriptor_or_file_cannot_join_after_internal_mispairing",
        "ignored": false
      },
      {
        "name": "native_file::selected::tests::every_script_role_and_style_sibling_is_refused_before_template_admission",
        "ignored": false
      },
      {
        "name": "native_file::selected::tests::unsupported_profiles_external_custom_and_malformed_envelopes_keep_descriptor_evidence",
        "ignored": false
      },
      {
        "name": "native_file::selected::tests::original_refused_handler_syntax_and_late_header_inputs_remain_owned",
        "ignored": false
      },
      {
        "name": "native_file::selected::tests::root_text_and_interpolation_use_original_visits_and_retained_input",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l1_to_l2/src/native_file/selected_scoped/tests.rs",
    "package": "vize_l1_to_l2",
    "binary": "vize_l1_to_l2",
    "prefix": "native_file::selected_scoped::tests::",
    "tests": [
      {
        "name": "native_file::selected_scoped::tests::whole_original_style_parser_and_completed_file_survive_movement",
        "ignored": false
      },
      {
        "name": "native_file::selected_scoped::tests::public_join_checks_physical_buffer_and_block_not_descriptor_allocation_identity",
        "ignored": false
      },
      {
        "name": "native_file::selected_scoped::tests::unsupported_css_retains_real_tokens_or_parser_error_without_partial_template",
        "ignored": false
      },
      {
        "name": "native_file::selected_scoped::tests::unsupported_envelope_profiles_keep_descriptor_without_fabricating_css",
        "ignored": false
      },
      {
        "name": "native_file::selected_scoped::tests::nondefault_public_profile_and_uncompleted_file_cannot_grant_scoped_authority",
        "ignored": false
      },
      {
        "name": "native_file::selected_scoped::tests::old_scriptless_setup_and_authored_style_gates_remain_intact",
        "ignored": false
      },
      {
        "name": "native_file::selected_scoped::tests::former_scoped_class_refusal_keeps_original_style_and_completed_class_custody",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l1_to_l2/src/native_file/selected_setup/tests/refusal.rs",
    "package": "vize_l1_to_l2",
    "binary": "vize_l1_to_l2",
    "prefix": "native_file::selected_setup::tests::refusal::",
    "tests": [
      {
        "name": "native_file::selected_setup::tests::refusal::setup_eligibility_refuses_before_any_original_template_node_and_keeps_stock_owner",
        "ignored": false
      },
      {
        "name": "native_file::selected_setup::tests::refusal::omitted_sibling_external_and_profile_refusals_preserve_descriptor_before_program_parse",
        "ignored": false
      },
      {
        "name": "native_file::selected_setup::tests::refusal::late_template_refusal_keeps_original_descriptor_program_and_actual_completed_unit",
        "ignored": false
      },
      {
        "name": "native_file::selected_setup::tests::refusal::old_scriptless_entry_stays_closed_for_every_setup_spelling",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l1_to_l2/tests/if_facts_aliases.rs",
    "package": "vize_l1_to_l2",
    "binary": "integration",
    "prefix": "if_facts_aliases::",
    "tests": [
      {
        "name": "if_facts_aliases::real_lowering_and_pass_aliases_borrow_the_canonical_fact_type",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l1_to_l2/tests/pug_lowering/include_cycles.rs",
    "package": "vize_l1_to_l2",
    "binary": "integration",
    "prefix": "pug_lowering::include_cycles::",
    "tests": [
      {
        "name": "pug_lowering::include_cycles::direct_branching_cycle_stops_after_two_reads",
        "ignored": false
      },
      {
        "name": "pug_lowering::include_cycles::indirect_branching_cycle_stops_after_four_reads",
        "ignored": false
      },
      {
        "name": "pug_lowering::include_cycles::repeated_siblings_are_not_cycles",
        "ignored": false
      }
    ]
  },
  {
    "source": "davinci/vize_l1_to_l2/src/lang/expression.rs",
    "package": "vize_l1_to_l2",
    "binary": "vize_l1_to_l2",
    "prefix": "lower::expr::trim_tests::",
    "tests": [
      {
        "name": "lower::expr::trim_tests::trailing_line_comments_keep_exactly_their_authored_terminator",
        "ignored": false
      },
      {
        "name": "lower::expr::trim_tests::line_comments_before_the_last_token_keep_plain_trimming",
        "ignored": false
      }
    ]
  }
];
interface PolicyFile { source: string; tests: number; literals: number; literalSha256: string; productionSha256: string | null }
const POLICY_FILES: PolicyFile[] = [
  {
    "source": "davinci/vize_l0/src/config/document/tests.rs",
    "tests": 14,
    "literals": 122,
    "literalSha256": "fe0482dcc8a5a5ef131517998cbfe3c36f2ed2f0624ffb0cc30200efbc9e1482",
    "productionSha256": null
  },
  {
    "source": "davinci/vize_l0/src/config/model/linter_rule_options/define_macros_order/tests.rs",
    "tests": 3,
    "literals": 49,
    "literalSha256": "bb618ad67ff397446c52d4811e0829150a142634a0762e423a1e7742e6be0c5f",
    "productionSha256": null
  },
  {
    "source": "davinci/vize_l0/src/config/model/linter_rule_options/esquery/tests.rs",
    "tests": 3,
    "literals": 34,
    "literalSha256": "605ae529c2cafe16d3925d1304ccc61aa1ccd7105e8c51822df9880e295fbe4a",
    "productionSha256": null
  },
  {
    "source": "davinci/vize_l0/src/config/model/linter_rule_options/v_bind_style.rs",
    "tests": 7,
    "literals": 60,
    "literalSha256": "efd44a3fb33c5a1bb074eefd2efa421d5eab2257d601d0ea783b3c65ab6378da",
    "productionSha256": "3593d21c3a5806612b33e1287e43661964e36866b0698b98aab208c1920cf201"
  },
  {
    "source": "davinci/vize_l0/src/ts_emit.rs",
    "tests": 5,
    "literals": 75,
    "literalSha256": "2c348713c4e3f7ee4701e739bd6a18b3e57c99a4eaac22de32add7a4074458f1",
    "productionSha256": "83518c9350f9c923995231ceb815a93c5a6115fea6ff8c60aa994db8f778229d"
  },
  {
    "source": "davinci/vize_l1_to_l2/src/dialect/vue/lower/frozen.rs",
    "tests": 6,
    "literals": 21,
    "literalSha256": "a56af7999434882daf83de525c59cc927b877cd0eee3bb5f6d0d7093e7d807f2",
    "productionSha256": "8e46cc31a5f35575a7d3ac1789a11e9cc55d5b9755cb2158dded7fab51afc420"
  },
  {
    "source": "davinci/vize_l1_to_l2/src/native_file/selected/tests.rs",
    "tests": 6,
    "literals": 32,
    "literalSha256": "21cee694e8dd572e1ece8dde10da23b38ae5855c1f126229b275e0a27d6550af",
    "productionSha256": null
  },
  {
    "source": "davinci/vize_l1_to_l2/src/native_file/selected_scoped/tests.rs",
    "tests": 7,
    "literals": 39,
    "literalSha256": "bf838f6447647f837a35c18efeeebc046004fd3e39fc0429dad61c09889bb580",
    "productionSha256": null
  },
  {
    "source": "davinci/vize_l1_to_l2/src/native_file/selected_setup/tests/refusal.rs",
    "tests": 4,
    "literals": 32,
    "literalSha256": "5a6d1c0fdf6480bccc5c559dfa43a19082414df87652176597d54168773a6b2a",
    "productionSha256": null
  },
  {
    "source": "davinci/vize_l1_to_l2/tests/cfg_native_coordinates.rs",
    "tests": 2,
    "literals": 15,
    "literalSha256": "9f320e6e9e32bdf9c1b39959180c2b9254983df31f6ec7be0cc07d45c763c832",
    "productionSha256": null
  },
  {
    "source": "davinci/vize_l1_to_l2/tests/if_facts_aliases.rs",
    "tests": 1,
    "literals": 18,
    "literalSha256": "36728589bfa896d924d35f1a894be77e4d2c97def1750b0ad8a893cedd0a2d7f",
    "productionSha256": null
  },
  {
    "source": "davinci/vize_l1_to_l2/tests/pug_lowering/include_cycles.rs",
    "tests": 3,
    "literals": 21,
    "literalSha256": "7bf640e0e5b93afe4e787294bad04a80decc129a69dfdd8ad9425d7da447289b",
    "productionSha256": null
  },
  {
    "source": "davinci/vize_l1_to_l2/tests/pug_lowering/include_limits.rs",
    "tests": 5,
    "literals": 36,
    "literalSha256": "18a5c74d2a5fddf94b477e3c747e4f80a62cf132301f50ede0c4b41926e80593",
    "productionSha256": null
  },
  {
    "source": "davinci/vize_l1_to_l2/tests/vue_file/ordinary.rs",
    "tests": 4,
    "literals": 37,
    "literalSha256": "a21b8312c2a34ea83ba0ffeafae37d16927df01350412543e2d2d4c88a5908ae",
    "productionSha256": null
  }
];
function object(value: unknown): Record<string, unknown> { assert(value !== null && typeof value === "object" && !Array.isArray(value)); return value as Record<string, unknown>; }
function text(value: unknown): string { assert(typeof value === "string"); return value; }
function decode(bytes: Uint8Array): string { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
function readText(path: string): string { return decode(readFileSync(path)); }
function parse(text: string): unknown { const result: unknown = JSON.parse(text); return result; }
function writeJson(path: string, value: unknown): void { writeFileSync(path, JSON.stringify(value, null, 2)); }
function required(name: string): string { const value = process.env[name]; assert(value, `missing ${name}`); return value; }

export function decodeCapturedCommand(captured: CapturedCommand, retain: (raw: CapturedCommand) => void): { stdout: string; stderr: string } {
  retain(captured);
  return { stdout: decode(captured.stdout), stderr: decode(captured.stderr) };
}

export function validateRuntimeVectors(value: unknown): RuntimeReceipt {
  assert(Array.isArray(value) && value.length === 2, "expected exactly two Rust runtime vectors");
  const vectors: RuntimeVector[] = value.map((raw: unknown) => {
    const row = object(raw);
    assert(Array.isArray(row.units));
    const units: number[] = row.units.map((unit: unknown) => { assert(typeof unit === "number" && Number.isInteger(unit) && unit >= 0 && unit <= 0xffff); return unit; });
    return { id: text(row.id), units, literal: text(row.literal) };
  });
  const all = vectors[0], adjacent = vectors[1];
  assert(all && adjacent);
  assert.equal(all.id, "all-code-units");
  assert.equal(all.units.length, 65_536);
  for (let index = 0; index <= 0xffff; index++) assert.equal(all.units[index], index, `expected all-unit sequence ${index}`);
  assert.equal(adjacent.id, "adjacent-surrogates");
  assert.deepEqual(adjacent.units, ADVERSARIAL);
  let codeUnits = 0;
  for (const vector of vectors) {
    const actual: unknown = JSON.parse(vector.literal);
    assert(typeof actual === "string", "emitted literal must evaluate to a string");
    assert.equal(actual.length, vector.units.length, `${vector.id}: code-unit length drift`);
    for (let index = 0; index < actual.length; index++) assert.equal(actual.charCodeAt(index), vector.units[index], `${vector.id}: code unit ${index}`);
    codeUnits += actual.length;
  }
  assert.equal(codeUnits, 65_545);
  return { vectors: vectors.length, codeUnits, rows: vectors.map((row) => ({ id: row.id, units: row.units.length, literalSha256: sha256(row.literal) })) };
}

function protocolControls(retainedDirectory?: string): { positive: RuntimeReceipt; rejected: string[]; malformedCommand: Record<string, unknown> } {
  const all = Array.from({ length: 65_536 }, (_, index) => index);
  const row = (id: string, units: number[]): RuntimeVector => ({ id, units, literal: JSON.stringify(units.map((unit) => String.fromCharCode(unit)).join("")) });
  const positive = [row("all-code-units", all), row("adjacent-surrogates", [...ADVERSARIAL])];
  const rejected: string[] = [];
  const reject = (label: string, input: unknown): void => { assert.throws(() => validateRuntimeVectors(input), label); rejected.push(label); };
  const first = positive[0], second = positive[1];
  assert(first && second);
  reject("truncated-packet", [first]);
  reject("truncated-literal", [{ ...first, literal: first.literal.slice(0, -1) }, second]);
  reject("corrupted-literal", [first, { ...second, literal: row(second.id, ADVERSARIAL.map((unit, index) => index === 0 ? 0xfffd : unit)).literal }]);
  reject("truncated-unit-vector", [{ ...first, units: all.slice(1) }, second]);
  reject("corrupted-expected-unit", [first, { ...second, units: ADVERSARIAL.map((unit, index) => index === 0 ? 0xfffd : unit) }]);
  reject("out-of-range-unit", [first, { ...second, units: [...ADVERSARIAL.slice(0, -1), 65_536] }]);
  const controlsDirectory = retainedDirectory ?? mkdtempSync(join(tmpdir(), "vize-js-string-raw-control-"));
  mkdirSync(controlsDirectory, { recursive: true });
  try {
    const child = spawnSync(process.execPath, ["-e", 'process.stdout.write(Uint8Array.from([255])); process.stderr.write("raw stderr\\n"); process.exitCode = 17;']);
    let retained: Record<string, unknown> | undefined;
    assert.throws(() => decodeCapturedCommand({
      stdout: child.stdout ?? Buffer.alloc(0), stderr: child.stderr ?? Buffer.alloc(0),
      status: child.status, signal: child.signal, error: child.error?.message ?? null,
    }, (raw) => {
      writeFileSync(join(controlsDirectory, "malformed.stdout.bin"), raw.stdout);
      writeFileSync(join(controlsDirectory, "malformed.stderr.bin"), raw.stderr);
      retained = {
        status: raw.status, signal: raw.signal, error: raw.error,
        stdoutSha256: sha256(raw.stdout), stderrSha256: sha256(raw.stderr),
        stdoutBytes: raw.stdout.byteLength, stderrBytes: raw.stderr.byteLength,
      };
      writeJson(join(controlsDirectory, "malformed-command.json"), retained);
    }), TypeError, "malformed output must fail only after its raw evidence is retained");
    assert(retained);
    assert.deepEqual(readFileSync(join(controlsDirectory, "malformed.stdout.bin")), Buffer.from([255]));
    assert.deepEqual(readFileSync(join(controlsDirectory, "malformed.stderr.bin")), Buffer.from("raw stderr\n"));
    assert.deepEqual(parse(readText(join(controlsDirectory, "malformed-command.json"))), retained);
    assert.equal(retained.status, 17); assert.equal(retained.signal, null); assert.equal(retained.error, null);
    return { positive: validateRuntimeVectors(positive), rejected, malformedCommand: retained };
  } finally {
    if (retainedDirectory === undefined) rmSync(controlsDirectory, { recursive: true });
  }
}

function treeEntries(output: string): TreeEntry[] {
  return output.split("\0").filter(Boolean).map((line) => {
    const match = /^([0-7]+) (blob|commit) ([0-9a-f]{40})\t([\s\S]+)$/.exec(line);
    assert(match);
    const [, mode, type, blob, path] = match;
    assert(mode && type && blob && path);
    return { mode, type, blob, path };
  });
}
function isLock(path: string): boolean { return /^(Cargo\.lock|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|npm-shrinkwrap\.json)$/.test(basename(path)); }

/** Retain literal tokens while masking them and comments for declaration checks. */
function rustLex(source: string): { masked: string; literals: string[] } {
  const masked = source.split("");
  const literals: string[] = [];
  let index = 0;
  while (index < source.length) {
    let end: number | undefined;
    let literal = false;
    if (source.startsWith("//", index)) {
      const newline = source.indexOf("\n", index);
      end = newline < 0 ? source.length : newline;
    } else if (source.startsWith("/*", index)) {
      let depth = 1;
      let cursor = index + 2;
      while (cursor < source.length && depth > 0) {
        if (source.startsWith("/*", cursor)) { depth++; cursor += 2; }
        else if (source.startsWith("*/", cursor)) { depth--; cursor += 2; }
        else cursor++;
      }
      assert.equal(depth, 0, "unterminated Rust comment in source receipt");
      end = cursor;
    } else {
      const tail = source.slice(index);
      const raw = /^(?:br|r)(#*)"/.exec(tail);
      const character = /^(?:b)?'(?:\\(?:u\{[a-fA-F0-9]+\}|[^\n])|[^'\n\\])'/.exec(tail);
      if (raw) {
        const hashes = raw[1]; assert(hashes !== undefined);
        const closing = '"' + hashes;
        const close = source.indexOf(closing, index + raw[0].length);
        assert(close >= 0, "unterminated Rust raw string in source receipt");
        end = close + closing.length; literal = true;
      } else if (character) {
        end = index + character[0].length; literal = true;
      } else if (source[index] === '"') {
        let cursor = index + 1;
        let closed = false;
        while (cursor < source.length) {
          if (source[cursor] === "\\") { cursor += 2; continue; }
          if (source[cursor++] === '"') { closed = true; break; }
        }
        assert(closed, "unterminated Rust string in source receipt");
        end = cursor; literal = true;
      }
    }
    if (end === undefined) { index++; continue; }
    if (literal) literals.push(source.slice(index, end));
    for (let cursor = index; cursor < end; cursor++) if (masked[cursor] !== "\n") masked[cursor] = " ";
    index = end;
  }
  return { masked: masked.join(""), literals };
}

function rustTests(source: string, lexed = rustLex(source)): SourceTest[] {
  const found: SourceTest[] = [];
  for (const match of lexed.masked.matchAll(/\bfn\s+([A-Za-z_][A-Za-z_0-9]*)\s*\(/g)) {
    const name = match[1]; assert(name);
    let start = match.index;
    const attributes: string[] = [];
    for (;;) {
      let cursor = start;
      while (cursor > 0 && /\s/.test(lexed.masked[cursor - 1] ?? "")) cursor--;
      if (lexed.masked[cursor - 1] !== "]") break;
      const end = cursor;
      let depth = 1; cursor--;
      while (cursor > 0 && depth > 0) {
        cursor--;
        if (lexed.masked[cursor] === "]") depth++;
        if (lexed.masked[cursor] === "[") depth--;
      }
      if (depth !== 0 || lexed.masked[cursor - 1] !== "#") break;
      start = cursor - 1;
      attributes.unshift(source.slice(start, end));
    }
    if (!attributes.some((attribute) => /^#\[\s*test\s*\]$/.test(attribute))) continue;
    const open = lexed.masked.indexOf("{", match.index + match[0].length);
    assert(open >= 0);
    let depth = 1, cursor = open + 1;
    while (cursor < lexed.masked.length && depth > 0) {
      if (lexed.masked[cursor] === "{") depth++;
      if (lexed.masked[cursor] === "}") depth--;
      cursor++;
    }
    assert.equal(depth, 0, `unclosed Rust test ${name}`);
    found.push({ name, attributes, ignored: attributes.some((attribute) => /^#\[\s*ignore\b/.test(attribute)), source: source.slice(start, cursor) });
  }
  return found;
}

function testDeclarations(tests: SourceTest[]): { name: string; attributes: string[]; ignored: boolean }[] {
  return tests.map(({ name, attributes, ignored }) => ({ name, attributes, ignored }));
}

function trimModule(source: string): { module: string; production: string; end: number } {
  const masked = rustLex(source).masked;
  const declarations = [...masked.matchAll(/^#\[cfg\(test\)\]\nmod trim_tests \{/gm)];
  assert.equal(declarations.length, 1, "expected one actual trim_tests module");
  const declaration = declarations[0]; assert(declaration);
  const start = declaration.index;
  const open = masked.indexOf("{", start); assert(open >= 0);
  let depth = 1, end = open + 1;
  while (end < masked.length && depth > 0) {
    if (masked[end] === "{") depth++;
    if (masked[end] === "}") depth--;
    end++;
  }
  assert.equal(depth, 0, "unclosed trim_tests module");
  return { module: source.slice(start, end), production: source.slice(0, start) + source.slice(end), end };
}

function libraryModuleRoute(source: string, affected: AffectedSource, paths: ReadonlySet<string>): string[] {
  assert.equal(affected.binary, affected.package);
  assert(affected.package === "vize_l0" || affected.package === "vize_l1_to_l2");
  assert(affected.prefix.endsWith("::"));
  const segments = affected.prefix.slice(0, -2).split("::");
  let directory = `davinci/${affected.package}/src`;
  let owner = directory + "/lib.rs";
  const route: string[] = [];
  for (const [index, segment] of segments.entries()) {
    assert(/^[a-z_]+$/.test(segment));
    let declarations: RegExpMatchArray[] = [];
    const seen = new Set<string>();
    while (declarations.length === 0) {
      assert(!seen.has(owner), "cyclic module include while proving a test prefix"); seen.add(owner);
      const raw = readText(join(source, owner));
      declarations = [...rustLex(raw).masked.matchAll(new RegExp(`^\\s*(?:pub(?:\\([^)]*\\))?\\s+)?mod ${segment}\\s*([;{])`, "gm"))];
      if (declarations.length !== 0) break;
      const includes = [...raw.matchAll(/^include!\("([^"\n]+)"\);$/gm)];
      assert.equal(includes.length, 1, `missing actual library module ${owner}::${segment}`);
      const relative = includes[0]?.[1]; assert(relative);
      const included = join(dirname(owner), relative);
      assert(paths.has(included), "module include escaped the pinned source tree");
      route.push(`${owner} -> include ${included}`);
      owner = included;
    }
    assert.equal(declarations.length, 1, `ambiguous library module ${owner}::${segment}`);
    const kind = declarations[0]?.[1]; assert(kind);
    route.push(`${owner} -> mod ${segment}`);
    if (kind === "{") {
      assert.equal(index, segments.length - 1, "only the final test module may be inline");
      assert.equal(owner, affected.source, "inline test prefix escaped its actual source");
      return route;
    }
    directory += "/" + segment;
    owner = paths.has(directory + ".rs") ? directory + ".rs" : directory + "/mod.rs";
    assert(paths.has(owner), "test module has no pinned source file");
  }
  assert.equal(owner, affected.source, "library test prefix escaped its actual source");
  return route;
}

async function main(): Promise<void> {
  if (process.argv.includes("--protocol-controls")) { console.log(JSON.stringify(protocolControls(), null, 2)); return; }
  const preflightOnly = process.argv.includes("--preflight-only");
  const phase = preflightOnly ? "preflight" : "correctness";
  const root = resolve(required("GITHUB_WORKSPACE"));
  const source = join(root, "head");
  const out = join(root, "js-string-semantics");
  mkdirSync(out, { recursive: true });
  const receiptPath = join(out, preflightOnly ? "preflight-receipt.json" : "receipt.json");
  const commands: CommandReceipt[] = [];
  const failures: { name: string; message: string; stack: string | null }[] = [];
  const receipt: Record<string, unknown> = {
    schema: "vize.js-string-semantics.v1", driver: required("GITHUB_SHA"), node: process.version,
    base: BASE, head: HEAD, phase, outcome: "running", commands, failures,
  };
  const save = (): void => writeJson(receiptPath, receipt);
  function command(label: string, argv: string[], cwd = source, env: NodeJS.ProcessEnv = process.env, retain = true): string {
    const executable = argv[0]; assert(executable);
    const evidenceLabel = `${phase}-${label}`;
    const child = spawnSync(executable, argv.slice(1), { cwd, env, maxBuffer: 256 * 1024 * 1024 });
    const { stdout, stderr } = decodeCapturedCommand({
      stdout: child.stdout ?? Buffer.alloc(0), stderr: child.stderr ?? Buffer.alloc(0),
      status: child.status, signal: child.signal, error: child.error?.message ?? null,
    }, (raw) => {
      writeFileSync(join(out, `${evidenceLabel}.stdout.bin`), raw.stdout);
      writeFileSync(join(out, `${evidenceLabel}.stderr.bin`), raw.stderr);
      commands.push({ label: evidenceLabel, argv, cwd, status: raw.status, signal: raw.signal, error: raw.error,
        stdoutSha256: sha256(raw.stdout), stderrSha256: sha256(raw.stderr), stdoutBytes: raw.stdout.byteLength, stderrBytes: raw.stderr.byteLength });
      save();
    });
    if (retain) { writeFileSync(join(out, `${evidenceLabel}.stdout.txt`), stdout); writeFileSync(join(out, `${evidenceLabel}.stderr.txt`), stderr); }
    save();
    assert.equal(child.status, 0, `${label}: ${child.error?.message ?? ""}\n${stdout.slice(-8000)}${stderr.slice(-8000)}`);
    return stdout;
  }
  const git = (label: string, args: string[], retain = false): string => command(label, ["git", ...args], source, process.env, retain);
  try {
    assert.equal(process.version, "v24.14.0");
    receipt.driverFiles = [
      "tools/benchmarks/scripts/js-string-semantics.ts", "tools/benchmarks/scripts/patina-profile-support.ts",
      "tools/benchmarks/scripts/patina-qualification-tsconfig.json", ".github/workflows/js-string-semantics.yml",
      ".github/workflows/patina-entity-correctness.yml",
      ".github/actions/qualify-patina-observers/action.yml",
    ].map((path) => ({ path, sha256: sha256(readFileSync(join(root, path))) }));
    assert.equal(git("head-revision", ["rev-parse", "HEAD"]).trim(), HEAD);
    assert.equal(git("clean-head", ["status", "--porcelain", "--untracked-files=all"]), "", "source checkout must be clean");
    git("base-ancestor", ["merge-base", "--is-ancestor", BASE, HEAD]);
    const baseTree = git("base-tree-id", ["rev-parse", `${BASE}^{tree}`]).trim();
    const headTree = git("head-tree-id", ["rev-parse", `${HEAD}^{tree}`]).trim();
    assert.equal(headTree, HEAD_TREE, "approved source tree changed");
    const before = treeEntries(git("base-tree", ["ls-tree", "-r", "-z", BASE]));
    const after = treeEntries(git("head-tree", ["ls-tree", "-r", "-z", HEAD]));
    const locksBefore = before.filter((entry) => isLock(entry.path)), locksAfter = after.filter((entry) => isLock(entry.path));
    const manifestsBefore = before.filter((entry) => basename(entry.path) === "Cargo.toml"), manifestsAfter = after.filter((entry) => basename(entry.path) === "Cargo.toml");
    assert.equal(locksBefore.length, 48); assert.equal(locksAfter.length, 48);
    assert.equal(manifestsBefore.length, 77); assert.equal(manifestsAfter.length, 77);
    assert.deepEqual(locksBefore, locksAfter, "lock blobs changed");
    assert.deepEqual(manifestsBefore, manifestsAfter, "Cargo manifest blobs changed");
    writeJson(join(out, "unchanged-locks.json"), locksAfter);
    writeJson(join(out, "unchanged-cargo-manifests.json"), manifestsAfter);
    const changed = git("changed-paths", ["diff", "--no-renames", "--name-only", "-z", BASE, HEAD]).split("\0").filter(Boolean).sort();
    assert.deepEqual(changed, [...ALLOWED].sort(), "product diff escaped the 35 reviewed paths");
    assert.equal(git("final-policy-parent", ["rev-parse", `${HEAD}^`]).trim(), POLICY_HEAD);
    assert.equal(git("policy-parent", ["rev-parse", `${POLICY_HEAD}^`]).trim(), POLICY_PARENT);
    const finalPolicyPaths = git("final-policy-paths", ["diff", "--name-only", "-z", POLICY_HEAD, HEAD]).split("\0").filter(Boolean).sort();
    assert.deepEqual(finalPolicyPaths, [...FINAL_POLICY_FILES].sort(), "final test-policy repair escaped its two files");
    const oldExpression = git("final-policy-expression-parent", ["show", `${POLICY_HEAD}:${FINAL_POLICY_FILES[0]}`]);
    const newExpression = readText(join(source, FINAL_POLICY_FILES[0]));
    const oldTrim = trimModule(oldExpression), newTrim = trimModule(newExpression);
    assert.equal(newTrim.module, oldTrim.module, "trim_tests module changed instead of moving intact");
    assert.equal(sha256(newTrim.module), "077e405cd00995d6a2188a141675bca3e6703deadeb5113b67752c8e6b6a536a");
    assert.equal(newExpression.slice(newTrim.end).trim(), "", "trim_tests is not the final item");
    assert.deepEqual(rustTests(newExpression), rustTests(oldExpression), "moved test declarations or bodies changed");
    const oldProduction = rustLex(oldTrim.production), newProduction = rustLex(newTrim.production);
    const productionTokens = (masked: string): string => masked.replace(/\s+/g, "");
    assert.equal(productionTokens(newProduction.masked), productionTokens(oldProduction.masked), "production tokens changed during module relocation");
    assert.deepEqual(newProduction.literals, oldProduction.literals, "production literals changed during module relocation");
    const productionTokensSha256 = sha256(productionTokens(newProduction.masked));
    assert.equal(productionTokensSha256, "c8f541cfff82226cea8c1d14cb73770bc7bdf3227897fd1a3f29fe09882bc7ac");
    const productionLiteralTokensSha256 = sha256(JSON.stringify(newProduction.literals));
    assert.equal(productionLiteralTokensSha256, "889351f526bec02a023d33c7c2e2b459b79bd72a643c93e26530887f35359a49");
    const oldScoped = git("final-policy-scoped-parent", ["show", `${POLICY_HEAD}:${FINAL_POLICY_FILES[1]}`]);
    const newScoped = readText(join(source, FINAL_POLICY_FILES[1]));
    const oldLoop = `    for attr in ["style='color:red'"] {`;
    const newBlock = `    {\n        let attr = "style='color:red'";`;
    assert.equal(oldScoped.split(oldLoop).length, 2); assert.equal(newScoped.split(newBlock).length, 2);
    assert.equal(newScoped.replace(newBlock, oldLoop), oldScoped, "single-element-loop inverse did not recover the exact parent bytes");
    assert.deepEqual(rustLex(newScoped).literals, rustLex(oldScoped).literals, "single-element-loop repair changed comparison data");
    assert.equal(rustLex(newExpression).literals.length, 23); assert.equal(rustLex(newScoped).literals.length, 39);
    receipt.finalTestPolicyRepair = { parent: POLICY_HEAD, head: HEAD, paths: finalPolicyPaths, unchangedModuleSha256: sha256(newTrim.module), productionTokensSha256, productionLiteralTokensSha256, tests: testDeclarations(rustTests(newTrim.module)), singleLoopBodyInverseExact: true, sourceSha256: FINAL_POLICY_FILES.map((path) => ({ path, sha256: sha256(readFileSync(join(source, path))) })) };
    writeJson(join(out, `${phase}-final-test-policy-repair.json`), receipt.finalTestPolicyRepair);
    git("mechanical-parent-ancestor", ["merge-base", "--is-ancestor", MECHANICAL_PARENT, POLICY_PARENT]);
    const mechanicalChanges = git("mechanical-import-paths", ["diff", "--name-only", "-z", MECHANICAL_PARENT, POLICY_PARENT]).split("\0").filter(Boolean).sort();
    assert.deepEqual(mechanicalChanges, [...MECHANICAL_IMPORT_FILES].sort());
    receipt.mechanicalImportRepair = MECHANICAL_IMPORT_FILES.map((path, index) => {
      const original = git(`mechanical-import-source-${index}`, ["show", `${MECHANICAL_PARENT}:${path}`]);
      const actual = git(`mechanical-import-head-${index}`, ["show", `${POLICY_PARENT}:${path}`]);
      const originalTests = rustTests(original), actualTests = rustTests(actual);
      assert.deepEqual(actualTests, originalTests, `mechanical import repair changed a test body/attribute: ${path}`);
      const literals = rustLex(original).literals;
      assert.deepEqual(rustLex(actual).literals, literals, `mechanical import repair changed literal tokens: ${path}`);
      return { path, parent: MECHANICAL_PARENT, head: POLICY_PARENT, tests: testDeclarations(actualTests), testBodySha256: sha256(JSON.stringify(actualTests)), literalTokensSha256: sha256(JSON.stringify(literals)) };
    });
    writeFileSync(join(out, "product.patch"), git("product-diff", ["diff", "--binary", "--no-renames", BASE, HEAD, "--", ...ALLOWED]));
    const indexDirectory = mkdtempSync(join(out, `${phase}-inverse-index-`));
    const indexFile = join(indexDirectory, "index");
    assert(!existsSync(indexFile), "inverse proof must start with a fresh temporary index");
    const indexEnv = { ...process.env, GIT_INDEX_FILE: indexFile };
    const indexGit = ["git", "-c", "core.splitIndex=false", "-c", "index.sparse=false", "-c", "core.sparseCheckout=false"];
    const inverse: Record<string, unknown> = { indexDirectory, indexFile, baseTree, headTree, patchSha256: sha256(readFileSync(join(out, "product.patch"))) };
    receipt.inverse = inverse; save();
    command("inverse-read-tree", [...indexGit, "read-tree", HEAD], source, indexEnv);
    inverse.headIndexSha256 = sha256(readFileSync(indexFile)); save();
    command("inverse-apply", [...indexGit, "apply", "--cached", "--reverse", "--binary", join(out, "product.patch")], source, indexEnv);
    inverse.appliedIndexSha256 = sha256(readFileSync(indexFile)); save();
    inverse.recoveredTree = command("inverse-write-tree", [...indexGit, "write-tree"], source, indexEnv).trim();
    // write-tree may populate the index's cache-tree extension.
    inverse.baseIndexSha256 = sha256(readFileSync(indexFile)); save();
    assert.equal(inverse.recoveredTree, baseTree, "inverse patch did not recover the exact baseline tree");
    assert.equal(git("clean-head-after-inverse", ["status", "--porcelain", "--untracked-files=all"]), "", "inverse proof mutated the source checkout");
    save();
    const blobs = new Map(after.map((entry) => [entry.path, entry]));
    const baseBlobs = new Map(before.map((entry) => [entry.path, entry]));
    const sourceFiles = ALLOWED.map((path) => {
      const entry = blobs.get(path); assert(entry && entry.type === "blob");
      return { path, baseBlob: baseBlobs.get(path)?.blob ?? null, headBlob: entry.blob, sha256: sha256(readFileSync(join(source, path))) };
    });
    receipt.preflight = { baseTree, headTree, changed, lockCount: 48, cargoManifestCount: 77, sourceFiles };
    const policyPaths = git("policy-paths", ["diff", "--name-only", "-z", POLICY_PARENT, POLICY_HEAD]).split("\0").filter(Boolean).sort();
    assert.deepEqual(policyPaths, POLICY_FILES.map((file) => file.source).sort(), "bounded test-policy repair escaped its 14 files");
    let policyTests = 0, policyLiterals = 0;
    const policyRows = POLICY_FILES.map((file, index) => {
      const original = git(`policy-source-${index}`, ["show", `${POLICY_PARENT}:${file.source}`]);
      const actual = readText(join(source, file.source));
      const oldLex = rustLex(original), newLex = rustLex(actual);
      const oldTests = rustTests(original, oldLex), newTests = rustTests(actual, newLex);
      assert.deepEqual(testDeclarations(newTests), testDeclarations(oldTests), `policy repair changed test names/attributes: ${file.source}`);
      assert.equal(oldTests.length, file.tests); assert(oldTests.every((test) => !test.ignored));
      assert.deepEqual(newLex.literals, oldLex.literals, `policy repair changed literal tokens: ${file.source}`);
      assert.equal(oldLex.literals.length, file.literals);
      assert.equal(sha256(JSON.stringify(newLex.literals)), file.literalSha256, "reviewed literal receipt changed");
      if (file.productionSha256 !== null) {
        const oldBoundary = original.indexOf("#[cfg(test)]"), newBoundary = actual.indexOf("#[cfg(test)]");
        assert(oldBoundary >= 0 && newBoundary >= 0);
        const oldProduction = original.slice(0, oldBoundary), newProduction = actual.slice(0, newBoundary);
        assert.equal(newProduction, oldProduction, `production prefix changed: ${file.source}`);
        assert.equal(sha256(newProduction), file.productionSha256, "reviewed production prefix changed");
      }
      policyTests += oldTests.length; policyLiterals += oldLex.literals.length;
      return { ...file, tests: testDeclarations(newTests), sourceSha256: sha256(actual) };
    });
    assert.equal(policyRows.length, 14); assert.equal(policyTests, 70); assert.equal(policyLiterals, 591);
    receipt.testPolicyRepair = { parent: POLICY_PARENT, head: POLICY_HEAD, observedHead: HEAD, paths: policyPaths, tests: policyTests, ignored: 0, literalTokens: policyLiterals, files: policyRows };
    writeJson(join(out, `${phase}-test-policy-repair.json`), receipt.testPolicyRepair);
    const testsPrefix = "davinci/vize_l1_to_l2/tests/";
    const oldTestEntries = before.filter((entry) => entry.path.startsWith(testsPrefix));
    const newTestEntries = after.filter((entry) => entry.path.startsWith(testsPrefix));
    assert.deepEqual(newTestEntries.map((entry) => entry.path), oldTestEntries.map((entry) => entry.path), "L1 integration source/fixture paths changed");
    const sourceTests = new Map<string, SourceTest[]>();
    const oldSourceTests = new Map<string, SourceTest[]>();
    const testSourceRows: unknown[] = [], fixtureRows: unknown[] = [];
    let totalSourceTests = 0, ignoredSourceTests = 0, literalTokens = 0;
    for (const entry of newTestEntries) {
      const original = baseBlobs.get(entry.path); assert(original && original.type === "blob" && entry.type === "blob");
      if (!entry.path.endsWith(".rs")) {
        assert.deepEqual(entry, original, `test fixture blob changed: ${entry.path}`);
        const bytes = readFileSync(join(source, entry.path));
        fixtureRows.push({ ...entry, sha256: sha256(bytes), bytes: bytes.length });
        continue;
      }
      const actual = readText(join(source, entry.path));
      const baseline = original.blob === entry.blob ? actual : git(`baseline-test-source-${testSourceRows.length}`, ["show", `${BASE}:${entry.path}`]);
      // This sole added format goal replaces ToString's identical Display goal.
      const comparable = entry.path === testsPrefix + "pug_lowering.rs"
        ? actual.replace('.map_err(|error| vize_l0::cstr!("{error}"))', '.map_err(|error| error.to_string().as_str().into())')
        : actual;
      const originalLexed = rustLex(baseline), actualLexed = rustLex(comparable);
      assert.deepEqual(actualLexed.literals, originalLexed.literals, `test literal tokens changed: ${entry.path}`);
      const originalTests = rustTests(baseline, originalLexed), actualTests = rustTests(actual);
      assert.deepEqual(testDeclarations(actualTests), testDeclarations(originalTests), `test names/attributes changed: ${entry.path}`);
      sourceTests.set(entry.path, actualTests); oldSourceTests.set(entry.path, originalTests);
      totalSourceTests += originalTests.length;
      ignoredSourceTests += originalTests.filter((test) => test.ignored).length;
      literalTokens += originalLexed.literals.length;
      testSourceRows.push({ path: entry.path, baseBlob: original.blob, headBlob: entry.blob, tests: testDeclarations(actualTests), literalTokens: originalLexed.literals.length, literalTokensSha256: sha256(JSON.stringify(originalLexed.literals)) });
    }
    assert.equal(totalSourceTests, 822); assert.equal(ignoredSourceTests, 17);
    assert.equal(literalTokens, 5027); assert.equal(fixtureRows.length, 38);
    receipt.testSourceInvariance = { totalSourceTests, ignoredSourceTests, literalTokens, fixtureFiles: fixtureRows.length, files: testSourceRows, fixtures: fixtureRows };
    writeJson(join(out, `${phase}-test-source-invariance.json`), receipt.testSourceInvariance);
    const affectedRows: unknown[] = [];
    const pinnedPaths = new Set(after.map((entry) => entry.path));
    for (const affected of AFFECTED) {
      const actual = sourceTests.get(affected.source) ?? rustTests(readText(join(source, affected.source)));
      const baseline = oldSourceTests.get(affected.source) ?? rustTests(git(`baseline-affected-${affectedRows.length}`, ["show", `${BASE}:${affected.source}`]));
      assert.deepEqual(testDeclarations(actual), testDeclarations(baseline), `affected test declarations changed: ${affected.source}`);
      const declared = actual.map(({ name, ignored }) => ({ name: affected.prefix + name, ignored })).sort((a, b) => a.name.localeCompare(b.name));
      assert.deepEqual(declared, [...affected.tests].sort((a, b) => a.name.localeCompare(b.name)), `predeclared affected test scope drift: ${affected.source}`);
      if (affected.binary === "integration") {
        const segments = affected.source.slice(testsPrefix.length, -3).split("/");
        assert.equal(affected.prefix, segments.join("::") + "::");
        let parent = testsPrefix + "main.rs", directory = testsPrefix.slice(0, -1);
        for (const segment of segments) {
          assert(/^[a-z_]+$/.test(segment));
          assert.match(readText(join(source, parent)), new RegExp(`^mod ${segment};$`, "m"), `missing actual integration module ${segment}`);
          const next = directory + "/" + segment;
          parent = blobs.has(next + ".rs") ? next + ".rs" : next + "/mod.rs";
          directory = next;
        }
        assert.equal(parent, affected.source, "test module projection escaped its actual source");
      }
      const libraryRoute = affected.binary === affected.package
        ? libraryModuleRoute(source, affected, pinnedPaths)
        : null;
      if (affected.binary === "hash_domains") {
        const capture = actual.find((test) => test.name === "observe_pending_hash_domain_vectors");
        const originalCapture = baseline.find((test) => test.name === "observe_pending_hash_domain_vectors");
        assert(capture && originalCapture && capture.ignored && originalCapture.ignored);
        assert.equal(capture.source, originalCapture.source, "ignored capture declaration/body changed");
        receipt.ignoredHashCapture = { name: capture.name, ignored: true, executed: false, sourceSha256: sha256(capture.source) };
        writeFileSync(join(out, "unchanged-ignored-hash-capture.rs.txt"), capture.source);
      }
      affectedRows.push({ ...affected, sourceTests: declared, libraryRoute });
    }
    const affectedTests = AFFECTED.flatMap((affected) => affected.tests);
    assert.equal(affectedTests.length, 102); assert.equal(affectedTests.filter((test) => !test.ignored).length, 101);
    assert.equal(AFFECTED.filter((row) => row.binary === "integration").flatMap((row) => row.tests).length, 37);
    assert.equal(AFFECTED.filter((row) => row.binary === row.package).flatMap((row) => row.tests).length, 57);
    receipt.affectedSourceTests = affectedRows;
    writeJson(join(out, `${phase}-affected-source-tests.json`), affectedRows);
    const names = new Map<string, string[]>();
    for (const focus of FOCUSED) {
      const sourceText = readText(join(source, focus.source));
      const tests = rustTests(sourceText);
      const found = tests.map((test) => focus.filter + test.name).sort();
      assert.equal(found.length, focus.count, `${focus.label}: source test inventory drift`);
      assert(tests.every((test) => !test.ignored), `${focus.label}: ignored source test`);
      names.set(focus.label, found);
    }
    receipt.focusedSourceTests = Object.fromEntries(names);
    const expectedExecutions = new Set<string>();
    const originalExecutions = new Set<string>();
    for (const focus of FOCUSED) {
      const selected = names.get(focus.label); assert(selected);
      for (const name of selected) {
        expectedExecutions.add(`${focus.binary}::${name}`);
        originalExecutions.add(`${focus.binary}::${name}`);
      }
    }
    for (const [index, affected] of AFFECTED.entries()) for (const test of affected.tests) {
      if (test.ignored) continue;
      expectedExecutions.add(`${affected.binary}::${test.name}`);
      if (index < 12) originalExecutions.add(`${affected.binary}::${test.name}`);
    }
    const policyExecutions = new Set<string>();
    for (const file of POLICY_FILES) {
      const affected = AFFECTED.find((row) => row.source === file.source); assert(affected);
      for (const test of affected.tests) { assert(!test.ignored); policyExecutions.add(`${affected.binary}::${test.name}`); }
    }
    assert.equal(FOCUSED.reduce((count, focus) => count + focus.count, 0), 23);
    assert.equal(originalExecutions.size, 59); assert.equal(policyExecutions.size, 70);
    assert.equal([...policyExecutions].filter((test) => originalExecutions.has(test)).length, 11);
    const previousExecutions = new Set([...originalExecutions, ...policyExecutions]);
    assert.equal(previousExecutions.size, 118);
    const movedTests = AFFECTED.find((row) => row.source === FINAL_POLICY_FILES[0]); assert(movedTests);
    const finalPolicyExecutions = movedTests.tests.map((test) => { assert(!test.ignored); return `${movedTests.binary}::${test.name}`; });
    assert.equal(finalPolicyExecutions.length, 2); assert(finalPolicyExecutions.every((test) => !previousExecutions.has(test)));
    assert.equal(expectedExecutions.size, 120);
    assert.deepEqual([...expectedExecutions].sort(), [...new Set([...previousExecutions, ...finalPolicyExecutions])].sort());
    receipt.testScope = { leaf: 19, originalAffected: 40, policyAffected: 70, overlappingPolicyTests: 11, originalUniqueExecutions: 59, previousUniqueExecutions: 118, finalPolicyAffected: 2, affected: 101, overlappingExpressionGuardTests: 4, additionalExactCases: 97, totalUniqueExecutions: 120, buildBinaries: 6, expectedExecutions: [...expectedExecutions].sort() };
    const controls = protocolControls(join(out, `${phase}-raw-protocol-control`));
    receipt.protocolControls = controls;
    writeJson(join(out, "protocol-controls.json"), controls);
    save();
    if (preflightOnly) { receipt.outcome = "passed"; return; }
    receipt.rustc = command("rustc", ["rustc", "-Vv"]);
    assert(text(receipt.rustc).startsWith("rustc 1.100.0 "));
    const target = join(required("RUNNER_TEMP"), "js-string-semantics-target");
    assert(!existsSync(target), "Cargo target directory must be absent before the first build");
    receipt.targetWasAbsentBeforeBuild = true;
    save();
    const env = { ...process.env, CARGO_TARGET_DIR: target, CARGO_INCREMENTAL: "0", CARGO_BUILD_JOBS: "2" };
    receipt.buildEnvironment = { target, jobs: 2, incremental: 0, rustflags: process.env.RUSTFLAGS ?? null, encodedRustflags: process.env.CARGO_ENCODED_RUSTFLAGS ?? null, rustcWrapper: process.env.RUSTC_WRAPPER ?? null };
    const binaries = new Map<string, string>();
    const builds: unknown[] = []; receipt.builds = builds;
    mkdirSync(join(out, "binaries"), { recursive: true });
    for (const [packageName, target, selection] of [
      ["vize_l0", "vize_l0", ["--lib"]],
      ["vize_l1_to_l2", "vize_l1_to_l2", ["--lib"]],
      ["vize_l0", "expression_guard_right_associative", ["--test", "expression_guard_right_associative"]],
      ["vize_l0", "hash_domains", ["--test", "hash_domains"]],
      ["vize_l0", "profile_allocation_thread_law", ["--test", "profile_allocation_thread_law"]],
      ["vize_l1_to_l2", "integration", ["--test", "integration"]],
    ] as const) {
      const argv = ["cargo", "test", "--locked", "--profile", "ci-opt", "-p", packageName, ...selection, "--no-run", "--message-format=json-render-diagnostics"];
      const stdout = command(`${target}-build`, argv, source, env);
      writeFileSync(join(out, `${target}-build.stdout.jsonl`), stdout);
      const artifact = executableArtifact(cargoArtifacts(stdout), target);
      assert.equal(artifact.profile.test, true); assert.equal(artifact.profile.debug_assertions, false); assert.equal(artifact.profile.opt_level, "3");
      const binary = join(out, "binaries", target);
      copyExecutable(artifact.executable, binary);
      binaries.set(target, binary);
      builds.push({ package: packageName, target, argv, artifact, retainedBinary: binary, executableSha256: sha256(readFileSync(binary)) });
      save();
    }
    assert.equal(builds.length, 6); assert.equal(binaries.size, 6);
    const vectorsPath = join(out, "rust-generated-code-units.json");
    assert(!existsSync(vectorsPath), "runtime vectors must be produced by this execution");
    const executedTests = new Set<string>();
    const recordExecution = (binary: string, name: string): void => {
      const key = `${binary}::${name}`;
      assert(expectedExecutions.has(key), `unplanned executed test ${key}`);
      assert(!executedTests.has(key), `duplicate executed test ${key}`);
      executedTests.add(key);
    };
    const focusedResults: unknown[] = []; receipt.focusedResults = focusedResults;
    for (const focus of FOCUSED) {
      const binary = binaries.get(focus.binary); assert(binary);
      const listed = command(`${focus.label}-list`, [binary, focus.filter, "--list"], source, env).split(/\r?\n/).filter((line) => line.endsWith(": test")).map((line) => line.slice(0, -": test".length)).sort();
      assert.deepEqual(listed, names.get(focus.label), `${focus.label}: binary/source test inventory drift`);
      const stdout = command(`${focus.label}-tests`, [binary, focus.filter, "--nocapture", "--test-threads=1"], source, { ...env, VIZE_JS_STRING_OUTPUT: vectorsPath });
      const summary = /test result: ok\. ([0-9]+) passed; ([0-9]+) failed; ([0-9]+) ignored;/.exec(stdout);
      assert(summary); assert.equal(Number(summary[1]), focus.count); assert.equal(Number(summary[2]), 0); assert.equal(Number(summary[3]), 0);
      const executed = [...stdout.matchAll(/^test ([^\n]+) \.\.\. ok$/gm)].map((match) => { const name = match[1]; assert(name); return name; }).sort();
      assert.deepEqual(executed, listed, `${focus.label}: exact executed test list drift`);
      for (const name of executed) recordExecution(focus.binary, name);
      focusedResults.push({ ...focus, executed }); save();
    }
    const additionalResults: unknown[] = []; receipt.additionalResults = additionalResults;
    const additionalLists = new Map<string, string[]>();
    for (const affected of AFFECTED.filter((row) => row.binary !== "expression_guard_right_associative")) {
      const binary = binaries.get(affected.binary); assert(binary);
      let listed = additionalLists.get(affected.binary);
      if (listed === undefined) {
        listed = command(`${affected.binary}-list`, [binary, "--list"], source, env).split(/\r?\n/).filter((line) => line.endsWith(": test")).map((line) => line.slice(0, -": test".length)).sort();
        assert.equal(new Set(listed).size, listed.length, "duplicate binary test names");
        additionalLists.set(affected.binary, listed);
      }
      const directModule = affected.prefix !== ""
        ? listed.filter((name) => name.startsWith(affected.prefix) && !name.slice(affected.prefix.length).includes("::"))
        : listed;
      assert.deepEqual(directModule, affected.tests.map((test) => test.name).sort(), `affected binary/source test scope drift: ${affected.source}`);
      for (const test of affected.tests) {
        if (test.ignored) continue;
        const label = `affected-${additionalResults.length}`;
        // Successful captured output is retained without interleaving test-result lines.
        const argv = [binary, "--exact", test.name, "--show-output", "--test-threads=1"];
        const stdout = command(label, argv, source, env);
        const summary = /test result: ok\. ([0-9]+) passed; ([0-9]+) failed; ([0-9]+) ignored;/.exec(stdout);
        assert(summary); assert.equal(Number(summary[1]), 1); assert.equal(Number(summary[2]), 0); assert.equal(Number(summary[3]), 0);
        const executed = [...stdout.matchAll(/^test ([^\n]+) \.\.\. ok$/gm)].map((match) => { const name = match[1]; assert(name); return name; });
        assert.deepEqual(executed, [test.name], "exact affected test execution drift");
        recordExecution(affected.binary, test.name);
        additionalResults.push({ source: affected.source, binary: affected.binary, argv, executed }); save();
      }
    }
    assert.equal(additionalResults.length, 97);
    assert.deepEqual([...executedTests].sort(), [...expectedExecutions].sort());
    assert.equal(executedTests.size, 120);
    receipt.executedTests = [...executedTests].sort(); save();
    const runtime = validateRuntimeVectors(parse(readText(vectorsPath)));
    receipt.rustGeneratedRuntime = { ...runtime, packetSha256: sha256(readFileSync(vectorsPath)) };
    writeJson(join(out, "runtime-oracle.json"), receipt.rustGeneratedRuntime); save();
    command("clippy", ["cargo", "clippy", "--locked", "--profile", "ci-opt", "-p", "vize_l0", "-p", "vize_l1_to_l2", "--lib", "--tests", "--", "-D", "warnings"], source, env);
    assert.equal(git("clean-head-after-checks", ["status", "--porcelain", "--untracked-files=all"]), "");
    receipt.outcome = "passed";
  } catch (error: unknown) {
    const failure = { name: error instanceof Error ? error.name : typeof error, message: error instanceof Error ? error.message : String(error), stack: error instanceof Error ? error.stack ?? null : null };
    failures.push(failure); receipt.outcome = "failed"; writeJson(join(out, "failure.json"), failure); throw error;
  } finally { save(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
