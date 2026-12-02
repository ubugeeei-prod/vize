export const expected = {
  source: "bdcf083402cc4641b0b10ce202586f7a3c22ae3d",
  tree: "dc08f6ef4d01ea3de39555dcb7a51965781aac1f",
  base: {
    source: "609a688ae09c01a52a3c2ffa22c2acef742691d1",
    tree: "f3acb5eab85933160eafb049f044261ac3e4e519",
  },
  files: [
    [
      "crates/vize_canon/src/batch/import_rewriter/collect.rs",
      "3a6f131a3935ec763b786112d7d1585b29126c40a93b7ff41fc8a4b5a4f5edc5",
    ],
    [
      "crates/vize_canon/src/batch/import_rewriter/collect/tests.rs",
      "187c8a245521779e25d012ec0847470fdd40152b94fabaed902cb9e41250ec8d",
    ],
    [
      "crates/vize_canon/src/batch/virtual_project/package_route_reachability/sources.rs",
      "266859263c6dd88a814efb8f492309aa13f18ef1443590a2291e3c785daddf06",
    ],
    [
      "crates/vize_canon/src/batch/virtual_project/package_route_reachability/sources/tests.rs",
      "995674986c1a844b379bc79f4a543fe29c0be1b296d9353bc9935622abcf6820",
    ],
  ],
  locks: [
    ["Cargo.lock", "422e9a586fb8a251840acdd6dc951151cd67a927b332989f9a90c3f137f80941"],
    [
      "crates/vize_incremental/providers/graph/Cargo.lock",
      "0e8634f13a4e6fa0d9b674df546b8bd159256364f4e33b63fd76f20ef4eab282",
    ],
    ["editors/zed/Cargo.lock", "8784f940e1f58e82e76e82efb46d40b5fcc92bf758a20c1ef1f2d13c1cf6c726"],
    [
      "tests/external-consumers/armature-tokenizer/baseline/Cargo.lock",
      "b08b8629d9f0c7cac572624e431cd3a5b2d4f7c861320fbff00191da6f90248f",
    ],
    [
      "tests/formal/creusot/Cargo.lock",
      "f94b15b96fc013efdac865255d8f35064ba2d5d255e3a010610d8bc5d777a274",
    ],
  ],
  exact: [
    "batch::import_rewriter::collect::tests::repeated_syntax_forms_keep_one_occurrence_per_spelling_and_mode",
    "batch::import_rewriter::collect::tests::occurrence_order_is_first_seen_tuple_order_not_sorted_spelling",
    "batch::import_rewriter::collect::tests::owned_occurrence_names_outlive_the_source_and_parser_spans",
    "batch::import_rewriter::collect::tests::empty_single_and_large_duplicate_inputs_keep_the_same_contract",
    "batch::virtual_project::package_route_reachability::sources::tests::fresh_tsx_read_keeps_unicode_modes_and_one_unresolved_edge_per_tuple",
    "batch::virtual_project::package_route_reachability::sources::tests::equal_length_restored_mtime_edits_and_read_errors_stay_fresh",
    "batch::import_rewriter::facts::tests::ordered_views_keep_occurrence_modes_and_reuse_one_parse",
    "batch::import_rewriter_tests::modes::explicit_resolution_mode_attributes_override_the_importer_default",
  ],
  groups: [
    {
      prefix: "batch::virtual_project::package_route_reachability",
      names: [
        "batch::virtual_project::package_route_reachability::alias_scope_tests::another_scope_reuses_a_scan_only_when_its_aliases_answer_the_same",
        "batch::virtual_project::package_route_reachability::route_graph::tests::importer_package_graph_is_scanned_before_dependency_chunks",
        "batch::virtual_project::package_route_reachability::route_graph::tests::nested_package_graph_deduplicates_identity_and_stops_before_expansion",
        "batch::virtual_project::package_route_reachability::sources::tests::equal_length_restored_mtime_edits_and_read_errors_stay_fresh",
        "batch::virtual_project::package_route_reachability::sources::tests::fresh_tsx_read_keeps_unicode_modes_and_one_unresolved_edge_per_tuple",
        "batch::virtual_project::package_route_reachability::tests::budget_retains_every_resolved_but_unvisited_local_input",
        "batch::virtual_project::package_route_reachability::tests::cycles_and_duplicate_edges_have_exact_unique_work",
        "batch::virtual_project::package_route_reachability::tests::declaration_candidate_reaches_vue_before_oversized_runtime_bundle",
        "batch::virtual_project::package_route_reachability::tests::equal_input_lists_intern_to_one_allocation",
        "batch::virtual_project::package_route_reachability::tests::equal_routes_share_one_scan_per_budget",
        "batch::virtual_project::package_route_reachability::tests::graph_tests::nested_package_route_with_a_vue_source_reaches_vue",
        "batch::virtual_project::package_route_reachability::tests::graph_tests::seeded_candidates_stop_at_the_queue_bound_before_any_file_is_read",
        "batch::virtual_project::package_route_reachability::tests::long_cyclic_duplicate_graph_stops_at_exact_unique_work_bound",
        "batch::virtual_project::package_route_reachability::tests::missing_local_vue_candidate_is_retained_and_reaches_after_create",
        "batch::virtual_project::package_route_reachability::tests::oversized_source_is_not_read_or_parsed",
        "batch::virtual_project::package_route_reachability::tests::resolver_metrics_expose_the_exact_last_budgeted_work",
        "batch::virtual_project::package_route_reachability::tests::scans_sharing_source_facts_match_fresh_scans_and_read_each_file_once",
        "batch::virtual_project::package_route_reachability::tests::scans_sharing_sources_resolve_path_and_package_edges_once",
        "batch::virtual_project::package_route_reachability::tests::unique_edge_budget_deduplicates_before_stopping",
        "batch::virtual_project::package_route_reachability::tests::vue_target_after_the_file_boundary_fails_closed",
        "batch::virtual_project::package_route_reachability::tests::vue_target_at_the_file_boundary_is_reachable",
      ],
    },
    {
      prefix: "corsa_bridge::vue_dependencies_alias::context::routes",
      names: [
        "corsa_bridge::vue_dependencies_alias::context::routes::budget_tests::exhausted_editor_route_keeps_native_spelling_and_invalidation_inputs",
        "corsa_bridge::vue_dependencies_alias::context::routes::budget_tests::reachability_cache_separates_importer_and_resolution_context",
        "corsa_bridge::vue_dependencies_alias::context::routes::private_import_tests::ordinary_native_ts_packages_and_missing_private_targets_do_not_gain_shadows",
        "corsa_bridge::vue_dependencies_alias::context::routes::private_import_tests::original_private_ts_imports_materialize_manifest_and_target_for_both_hosts",
        "corsa_bridge::vue_dependencies_alias::context::routes::tests::editor_paths_declaration_is_inferred_inside_the_mirror",
        "corsa_bridge::vue_dependencies_alias::context::routes::tests::generated_runtime_support_never_creates_editor_route_state",
        "corsa_bridge::vue_dependencies_alias::context::routes::tests::generated_vue_helpers_do_not_expand_the_editor_project",
        "corsa_bridge::vue_dependencies_alias::context::routes::tests::rebuilt_discovery_reuses_session_reachability_until_an_input_changes",
        "corsa_bridge::vue_dependencies_alias::context::routes::tests::runtime_support_dependency_chain_stays_on_the_native_package_path",
      ],
    },
  ],
} as const;
