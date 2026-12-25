// Tests and Clippy runs for experimental Cargo features that the workspace
// suites never enable. Each row builds one feature surface; the PR planner
// selects the rows whose crates a change affects, and full qualification runs
// every row.
//
// Commands are Cargo arguments after the subcommand. The runner adds
// `--locked` and `--profile ci` (unless a command names its own profile) and
// `-- -D warnings` to Clippy. Ignored tests stay out of the lane: they read
// corpora selected outside the repository or measure time and allocations.
import { legacyLanguageServerCommands } from "./rust-feature-legacy.ts";
import { rustFeatureMatrix } from "./rust-feature-batches.ts";
import type { RustFeatureMatrix } from "./rust-feature-batches.ts";

export interface RustFeatureRow {
  readonly id: string;
  /** Workspace crates whose changes select the row. */
  readonly packages: readonly string[];
  readonly commands: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  /** Runs on Windows instead of Linux. */
  readonly windows?: boolean;
  /** Provisions the locked TypeScript runtime that native project tests require. */
  readonly runtime?: boolean;
}

const largeStack = { RUST_MIN_STACK: "16777216" };
const tsgo = {
  ...largeStack,
  VIZE_TEST_REQUIRE_TSGO: "1",
  VIZE_TEST_TSGO_PATH: "node_modules/@typescript/typescript-linux-x64/lib/tsc",
};

const listenerFeatures =
  "component-listener-queries,template-operand-queries,vize_ir_l2/position-index";
const propFeatures =
  "authored-bind-shorthand,component-prop-queries,template-operand-queries,vize_ir_l2/expression-queries,vize_ir_l2/position-index";
const arrowFeatures =
  "lexical-arrow-initializers,template-operand-queries,vize_ir_l2/position-index";
const importFeatures = "template-operand-queries,setup-component-imports,vize_ir_l2/position-index";

export const rustFeatureRows: readonly RustFeatureRow[] = [
  {
    id: "art-sources",
    packages: ["vize_gallery"],
    env: largeStack,
    commands: [
      "clippy -p vize_gallery --features art-source-products --lib --no-deps",
      "test -p vize_gallery --features art-source-products --test art_source_products",
    ],
  },
  {
    id: "bundler-blocks",
    packages: ["vize_compiler_sfc"],
    commands: [
      "clippy -p vize_compiler_sfc --features bundler-block-products --lib --no-deps",
      "test -p vize_compiler_sfc --features bundler-block-products --lib bundler::tests",
      "test -p vize_compiler_sfc --features bundler-block-products --test bundler_block_products -- --test-threads=1",
    ],
  },
  {
    id: "cli-feature-sets",
    packages: ["vize"],
    commands: [
      "check -p vize --bin vize --no-default-features",
      "check -p vize --bin vize --features glyph",
      "check -p vize --bin vize --features profiling",
    ],
  },
  {
    id: "client-server-decisions",
    packages: ["vize_ir_l3", "vize_compiler_emitter", "vize_compiler_sfc"],
    env: largeStack,
    commands: [
      "clippy -p vize_ir_l3 --features client-server-decisions --lib --no-deps",
      "clippy -p vize_compiler_emitter --features client-server-decisions --lib --no-deps",
      "test -p vize_compiler_emitter --features client-server-decisions --test native_dom_file --test native_ssr --test native_selected_ssr --test native_selected_root_text --test native_selected_template_output",
      "clippy -p vize_compiler_sfc --features vize_compiler_emitter/client-server-decisions --test client_server_decisions --no-deps",
      "test -p vize_compiler_sfc --features vize_compiler_emitter/client-server-decisions --test client_server_decisions -- --test-threads=1",
    ],
  },
  {
    id: "component-listeners",
    packages: ["vize_ir_l2", "vize_ir_l1_to_l2", "vize_language_server"],
    env: largeStack,
    commands: [
      "clippy -p vize_ir_l2 --features component-listener-queries,template-operand-queries --lib --no-deps",
      `clippy -p vize_ir_l1_to_l2 --features ${listenerFeatures} --lib --no-deps`,
      "clippy -p vize_language_server --features experimental-component-listeners,experimental-template-operand-products,micro-profiling --lib --no-deps",
      `test -p vize_ir_l1_to_l2 --features ${listenerFeatures} --test expression_queries component_listeners:: -- --test-threads=1`,
      "test -p vize_language_server --features experimental-component-listeners,experimental-template-operand-products,micro-profiling --lib event_rename:: -- --test-threads=1",
      "test -p vize_language_server --features experimental-component-listeners,experimental-template-operand-products,micro-profiling --lib named_dom_event_expressions_keep_their_checker_links_and_editor_exports",
    ],
  },
  {
    id: "component-props",
    packages: ["vize_ir_l2", "vize_ir_l1_to_l2", "vize_language_server"],
    env: largeStack,
    commands: [
      `clippy -p vize_ir_l1_to_l2 --features ${propFeatures} --lib --no-deps`,
      "clippy -p vize_language_server --features experimental-component-props,micro-profiling --lib --no-deps",
      "test -p vize_ir_l2 --features component-prop-queries --lib original_operand_checks",
      `test -p vize_ir_l1_to_l2 --features ${propFeatures} --test expression_queries shorthand:: -- --test-threads=1`,
      `test -p vize_ir_l1_to_l2 --features ${propFeatures} --test expression_query_alloc`,
      `test -p vize_ir_l1_to_l2 --features ${propFeatures} --test expression_queries component_props:: -- --test-threads=1`,
      "test -p vize_language_server --features experimental-component-props,micro-profiling --lib component_props::original:: -- --test-threads=1",
    ],
  },
  {
    id: "declaration-products",
    packages: [
      "vize_ir_l1",
      "vize_typechecker",
      "vize_typechecker_client",
      "vize_typechecker_session",
      "vize_language_server",
    ],
    env: tsgo,
    commands: [
      "clippy -p vize_typechecker_client -p vize_typechecker_session --features vize_typechecker_session/ambient-project-declarations --lib --no-deps",
      "clippy -p vize_language_server --features experimental-ambient-project --lib --no-deps",
      "test -p vize_typechecker --lib virtual_project::ambient_declarations::",
      "test -p vize_typechecker_client --features ambient-project-declarations --lib tracked_documents::tests::",
      "test -p vize_language_server --features experimental-ambient-project --lib corsa::ambient_project:: -- --test-threads=1",
      "clippy -p vize_typechecker_generator -p vize_typechecker --lib --features vize_typechecker/plain-script-bridges --no-deps",
      "test -p vize_typechecker --lib --features plain-script-bridges plain_exports::observed:: -- --test-threads=1",
      "clippy -p vize_ir_l1 --features authored-declarations --lib --no-deps",
      "clippy -p vize_typechecker --features authored-declarations --lib --no-deps",
      "clippy -p vize_language_server --features experimental-declaration-products,micro-profiling --lib --no-deps",
      "test -p vize_typechecker --features authored-declarations --lib batch::vue_template_ref_module::",
      "test -p vize_typechecker --features authored-declarations --lib batch::import_rewriter_dts_tests::",
      "test -p vize_language_server --features experimental-declaration-products,micro-profiling --lib server::state::global_tag_names::",
    ],
  },
  {
    id: "diagnostic-positions",
    packages: ["vize_shared_lib", "vize_compiler_emitter"],
    commands: [
      "test -p vize_shared_lib --features diagnostic-positions --lib line_index",
      "clippy -p vize_shared_lib --features diagnostic-positions --lib --no-deps",
      "clippy -p vize_compiler_emitter --features diagnostic-positions --lib --test program_projection --no-deps",
      "test -p vize_compiler_emitter --features diagnostic-positions --test program_projection --test vue_projection --test jsx_module_projection",
    ],
  },
  {
    id: "editor-script-queries",
    packages: ["vize_language_server"],
    env: largeStack,
    commands: [
      "clippy -p vize_language_server --features experimental-script-queries,micro-profiling --lib --no-deps",
      "test -p vize_language_server --features experimental-script-queries,micro-profiling --lib server::document_structure::symbols::tests",
      "test -p vize_language_server --features experimental-script-queries,micro-profiling --lib ide::file_rename::",
      "test -p vize_language_server --features experimental-script-queries,micro-profiling --lib source_project::script_queries:: -- --test-threads=1",
      "clippy -p vize_language_server --features experimental-script-tools,micro-profiling --lib --no-deps",
      "test -p vize_language_server --features experimental-script-tools,micro-profiling --lib source_project::script_queries::tools:: -- --test-threads=1",
      "clippy -p vize_language_server --features experimental-checker-script-queries,micro-profiling --lib --no-deps",
      "test -p vize_language_server --features experimental-checker-script-queries,micro-profiling --lib source_project::script_queries:: -- --test-threads=1",
    ],
  },
  {
    id: "expression-queries",
    packages: ["vize_ir_l2", "vize_ir_l1_to_l2", "vize_semantic_project"],
    env: largeStack,
    commands: [
      "clippy -p vize_ir_l2 -p vize_ir_l1_to_l2 --features vize_ir_l1_to_l2/setup-component-imports --lib --no-deps",
      `test -p vize_ir_l1_to_l2 --features ${importFeatures} --test expression_queries --test expression_query_alloc`,
      "clippy -p vize_semantic_project --features setup-render-products --lib --no-deps",
      "test -p vize_semantic_project --features setup-render-products --lib facts::",
    ],
  },
  {
    id: "graph-queries",
    packages: ["vize_ir_l2", "vize_ir_l2_to_l3", "vize_ir_l3", "vize_incremental"],
    env: largeStack,
    commands: [
      "test -p vize_ir_l2_to_l3 --features graph-queries",
      "test -p vize_ir_l2 --features position-index --lib query::position::index::",
      "test -p vize_incremental --features resident-providers",
      "test --profile ci-opt --manifest-path shared/incremental/providers/graph/Cargo.toml",
      "clippy -p vize_ir_l3 -p vize_incremental --features vize_incremental/resident-providers,vize_ir_l3/graph-queries --lib --no-deps",
    ],
  },
  {
    id: "image-alt-rule-group",
    packages: ["vize_ir_l2", "vize_linter"],
    commands: [
      "clippy -p vize_linter --lib --example native_image_alt_original --example native_image_alt_canonical",
      "clippy -p vize_linter --features canonical-rule-group --lib --test canonical_rule_group --no-deps",
      "test -p vize_linter --features canonical-rule-group --lib exhausted_walk_overrides_each_rule",
      "test -p vize_linter --features canonical-rule-group --test integration native_canonical_",
      "test -p vize_linter --features canonical-rule-group --test canonical_rule_group",
      "test -p vize_ir_l2 --features sparse-region-walk --lib",
    ],
  },
  {
    id: "js-string-values",
    packages: ["vize_shared_lib"],
    commands: [
      "clippy --profile ci-opt -p vize_shared_lib --features js-string-values --lib --tests",
      "test --profile ci-opt -p vize_shared_lib --features js-string-values --lib js_string::tests -- --test-threads=1",
    ],
  },
  {
    id: "jsx-module-projection",
    packages: ["vize_typechecker", "vize_compiler_emitter"],
    commands: [
      "test -p vize_typechecker --features component-projection-tests --test component_prop_projection",
      "test -p vize_compiler_emitter --features module-ir --test jsx_module_projection",
    ],
  },
  {
    id: "legacy-language-server",
    packages: ["vize", "vize_typechecker", "vize_language_server"],
    env: { RAYON_NUM_THREADS: "4" },
    commands: legacyLanguageServerCommands,
  },
  {
    id: "lexical-arrows",
    packages: [
      "vize_oxc_parser",
      "vize_ir_l1",
      "vize_ir_l2",
      "vize_ir_l1_to_l2",
      "vize_language_server",
    ],
    env: largeStack,
    commands: [
      "test -p vize_oxc_parser --features terminal-embedding --lib embedding::terminal::tests::",
      "clippy -p vize_ir_l1 --features retained-expressions --lib --no-deps",
      "test -p vize_ir_l1 --features retained-expressions --lib handoff::sequence::",
      "clippy -p vize_ir_l2 --features lexical-arrow-initializers --lib --no-deps",
      `clippy -p vize_ir_l1_to_l2 --features ${arrowFeatures} --lib --no-deps`,
      "clippy -p vize_language_server --features experimental-lexical-arrow-queries,micro-profiling --lib --no-deps",
      `test -p vize_ir_l1_to_l2 --features ${arrowFeatures} --test expression_queries lexical_arrows:: -- --test-threads=1`,
      `test -p vize_ir_l1_to_l2 --features ${arrowFeatures} --test expression_query_alloc`,
      "test -p vize_language_server --features experimental-lexical-arrow-queries,micro-profiling --lib tests::lexical:: -- --test-threads=1",
    ],
  },
  {
    id: "literal-products",
    packages: ["vize_ir_l2", "vize_typechecker", "vize_linter", "vize_language_server"],
    env: largeStack,
    commands: [
      "clippy -p vize_ir_l2 --features literal-assignments --lib --no-deps",
      "clippy -p vize_typechecker_generator -p vize_typechecker --features vize_typechecker/verified-literal-assignments --lib --no-deps",
      "clippy -p vize_linter --features verified-prefer-const --lib --no-deps",
      "clippy -p vize_language_server --features experimental-literal-products --lib --no-deps",
      "test -p vize_ir_l2 --features literal-assignments --lib query::script::assignments::",
      "test -p vize_language_server --features experimental-literal-products,micro-profiling --lib source_project::literal_products:: -- --test-threads=1",
      "clippy -p vize_ir_l2 --features recovered-literal-prefix --lib --no-deps",
      "clippy -p vize_language_server --features experimental-recovered-literal-prefix --lib --no-deps",
      "test -p vize_ir_l2 --features recovered-literal-prefix --lib query::script::assignments::prefix::",
      "test -p vize_language_server --features experimental-recovered-literal-prefix,micro-profiling --lib source_project::recovered_script:: -- --test-threads=1",
    ],
  },
  {
    id: "navigation-products",
    packages: ["vize_ir_l1_to_l2", "vize_language_server"],
    env: largeStack,
    commands: [
      "clippy -p vize_ir_l1_to_l2 --features native-navigation-products --lib --no-deps",
      "clippy -p vize_language_server --features experimental-navigation-products,micro-profiling --lib --no-deps",
      "test -p vize_ir_l1_to_l2 --features native-navigation-products --lib native_file::query::",
      "test -p vize_language_server --features experimental-navigation-products,micro-profiling --lib source_project::navigation::",
    ],
  },
  {
    id: "open-document-blocks",
    packages: ["vize_incremental", "vize_language_server"],
    commands: [
      "clippy -p vize_incremental --features open-block-queries --lib --example open_block_profile --no-deps",
      "clippy -p vize_language_server --features experimental-resident-blocks --lib --no-deps",
      "test -p vize_incremental --features open-block-queries --lib block_query::",
      "test -p vize_incremental --features open-block-queries --test descriptor",
      "test -p vize_language_server --features experimental-resident-blocks --lib source_project::blocks::tests",
    ],
  },
  {
    id: "plugin-template-products",
    packages: ["vize", "vize_linter", "vize_doctor", "vize_inspector"],
    env: largeStack,
    commands: [
      "clippy -p vize_linter --features plugin-template-facts --lib --no-deps",
      "clippy -p vize --features plugin-project-facts --lib --no-deps",
      "clippy -p vize_inspector --features inspector-template-products --lib --no-deps",
      "test -p vize_linter --features plugin-template-facts --lib plugin_batch::",
      "test -p vize_doctor --features application-analysis --test application_complexity",
      "test -p vize --features plugin-project-facts --test plugin_template_products -- --test-threads=1",
      "test -p vize_inspector --features inspector-template-products --lib inspector:: -- --test-threads=1",
      "test -p vize --no-default-features --features inspector-template-products --test inspector_template_products -- --test-threads=1",
    ],
  },
  {
    id: "production-reach",
    packages: ["vize_compiler_sfc"],
    commands: [
      "test -p vize_compiler_sfc --features legacy-dom-differential --test davinci_production_reach",
      "test -p vize_compiler_sfc --features legacy-dom-differential --test recorded_template_maps",
      "test -p vize_compiler_sfc --features legacy-dom-differential --test inline_constant_style",
    ],
  },
  {
    id: "profile-allocations",
    packages: ["vize_shared_lib", "vize_carton", "vize_ir_l1_to_l2"],
    commands: [
      "test -p vize_shared_lib --features micro-profiling --test profile_allocation_thread_law",
      "test -p vize_shared_lib --features micro-profiling --doc ProfileGuard",
      "test -p vize_shared_lib --features micro-profiling --test source_operations_profile",
      "test -p vize_carton --features micro-profiling --test davinci_profile_export per_span_allocation_counts_and_schema_validation",
      "clippy -p vize_ir_l1_to_l2 --features davinci-benchmark-profile --test provenance_profile_wire --no-deps",
      "test -p vize_ir_l1_to_l2 --features davinci-benchmark-profile --test provenance_profile_wire",
    ],
  },
  {
    id: "resident-template-passes",
    packages: ["vize_incremental", "vize_language_server"],
    env: largeStack,
    commands: [
      "clippy -p vize_incremental --features resident-template-passes --lib --no-deps",
      "test -p vize_incremental --features resident-template-passes --lib template::tests:: -- --test-threads=1",
      "test -p vize_incremental --features resident-template-passes --test resident_template_cost -- --test-threads=1",
      "clippy -p vize_language_server --features experimental-resident-template-passes --lib --no-deps",
      "test -p vize_language_server --features experimental-resident-template-passes,micro-profiling --lib source_project::template:: -- --test-threads=1",
      "test -p vize_language_server --features vize_ir_l1_to_l2/original-template-queries --test original_template_requests",
      "clippy -p vize_language_server --no-default-features --features experimental-component-passes,vize_ir_l1_to_l2/original-template-queries --test original_template_requests --no-deps",
      "test -p vize_language_server --no-default-features --features experimental-component-passes,vize_ir_l1_to_l2/original-template-queries --test original_template_requests",
      "test -p vize_language_server --no-default-features --features experimental-component-passes --doc run_vue_passes",
      "clippy -p vize_language_server --features experimental-scoped-component-session,experimental-literal-products,vize_ir_l1_to_l2/original-template-queries,vize_linter/original-template-lint --test original_template_requests --test component_tool_passes --no-deps",
      "test -p vize_language_server --features experimental-scoped-component-session,experimental-literal-products,vize_ir_l1_to_l2/original-template-queries,vize_linter/original-template-lint --test original_template_requests --test component_tool_passes -- --test-threads=1",
    ],
  },
  {
    id: "retained-script-formatting",
    packages: ["vize_formatter", "vize_ir_l1", "vize_ir_l2"],
    env: largeStack,
    commands: [
      "test -p vize_formatter --features retained-script --lib script::snapshot::",
      "test -p vize_formatter --features retained-script --test auto_line_endings --test sfc_empty_script_blocks --test import_sorting --test program_snapshot",
      "test -p vize_ir_l1 --features script-queries --lib container::vue::programs::",
      "test -p vize_ir_l2 --features script-queries --lib query::vue::",
      "test -p vize_formatter --features retained-script,vize_ir_l2/script-queries --test selected_script_programs",
    ],
  },
  {
    id: "retained-tsrx",
    packages: ["vize_compiler_emitter", "vize_linter"],
    commands: [
      "test -p vize_compiler_emitter --features retained-tsrx --test tsrx_retained",
      "test -p vize_compiler_emitter --features retained-tsrx,typescript --test tsrx_retained",
      "test -p vize_compiler_emitter --features typescript --test tsrx_dom",
      "clippy -p vize_linter --features retained-tsrx,vize_compiler_emitter/retained-tsrx --lib --test prepared_tsrx --no-deps",
      "test -p vize_linter --features retained-tsrx,vize_compiler_emitter/retained-tsrx --lib tsrx",
      "test -p vize_linter --features retained-tsrx,vize_compiler_emitter/retained-tsrx --test prepared_tsrx",
    ],
  },
  {
    id: "router-projects",
    packages: ["vize_ir_l1", "vize_ir_l2", "vize_language_server", "vize_semantic_project"],
    env: largeStack,
    commands: [
      "clippy -p vize_ir_l2 --features router-project-queries --lib --test router_project_queries --no-deps",
      "test -p vize_ir_l2 --features router-project-queries --test router_project_queries",
      "test -p vize_ir_l2 --features router-project-queries --lib framework::vue_router::path::tests::",
      "test -p vize_semantic_project --test davinci_routes",
      "test -p vize_language_server --lib ide::ecosystem::router",
    ],
  },
  {
    id: "script-binding-products",
    packages: ["vize_ir_l2", "vize_semantic", "vize_compiler_sfc", "vize_ffi"],
    commands: [
      "clippy --lib -p vize_ir_l2 -p vize_semantic -p vize_compiler_sfc --features vize_compiler_sfc/script-binding-products --no-deps",
      "test -p vize_ir_l2 --features script-declaration-queries --lib query::script::",
      "test -p vize_compiler_sfc --features script-binding-products --lib compile_script::binding_products:: -- --test-threads=1",
      "test -p vize_ffi --no-default-features --features wasm --lib -- wasm::cross_file::effect_summary::tests::",
    ],
  },
  {
    id: "script-query-tools",
    packages: ["vize_ir_l1", "vize_formatter", "vize_linter", "vize_typechecker"],
    env: largeStack,
    commands: [
      "clippy -p vize_ir_l1 --features authored-script-queries --lib --no-deps",
      "test -p vize_ir_l1 --features authored-script-queries --lib embed::authored_program::",
      "clippy -p vize_formatter --features observed-template --lib --no-deps",
      "test -p vize_formatter --features observed-template --lib formatter::",
      "clippy -p vize_linter --features authored-script-rules --lib --no-deps",
      "test -p vize_linter --features authored-script-rules --doc rules::script::authored",
      "test -p vize_linter --features authored-script-rules --test authored_script_rules -- --test-threads=1",
      "clippy -p vize_typechecker_generator -p vize_typechecker --features vize_typechecker/authored-script-diagnostics --lib --no-deps",
      "test -p vize_typechecker_generator --features authored-script-diagnostics --lib script_parse:: -- --test-threads=1",
    ],
  },
  {
    id: "scss-products",
    packages: [
      "vize_shared_lib",
      "vize_ir_l1",
      "vize_ir_l1_to_l2",
      "vize_ir_l2",
      "vize_compiler_emitter",
      "vize_compiler_sfc",
      "vize_formatter",
      "vize_language_server",
    ],
    env: largeStack,
    commands: [
      "clippy -p vize_ir_l2 --features scss-rules --lib --no-deps",
      "test -p vize_shared_lib --features lsp-line-break-search --lib line_index::lsp_breaks",
      "test -p vize_shared_lib --features lsp-line-break-search --test lsp_line_breaks",
      "test -p vize_ir_l1 --features independent-style-blocks --lib container::vue::descriptor::style_tests::",
      "clippy -p vize_ir_l1_to_l2 --features component-text-condense --lib --no-deps",
      "test -p vize_ir_l1_to_l2 --features component-text-condense --lib",
      "test -p vize_compiler_emitter --no-default-features --features expanded-css --test expanded_css",
      "test -p vize_compiler_emitter --no-default-features --features scoped-expanded-css --doc append_scoped",
      "clippy -p vize_compiler_emitter --features scoped-scss,indexed-source-maps --lib --no-deps",
      "test -p vize_compiler_emitter --features indexed-source-maps --lib write::source_map::indexed",
      "test -p vize_compiler_emitter --features indexed-source-maps,serde_json/preserve_order --lib write::source_map::indexed",
      "clippy -p vize_compiler_sfc --features native-scoped-scss --lib --no-deps",
      "test -p vize_compiler_sfc --features native-scoped-scss --test scss_products -- --test-threads=1",
      "test -p vize_compiler_sfc --features native-scoped-scss --test native_sfc_scss -- --test-threads=1",
      "clippy -p vize_compiler_sfc --features verified-scss-edits --lib --no-deps",
      "clippy -p vize_formatter --features observed-style --lib --no-deps",
      "test -p vize_formatter --features observed-style --test observed_style -- --test-threads=1",
      "clippy -p vize_language_server --features experimental-scss-definitions --lib --no-deps",
      "test -p vize_language_server --features experimental-scss-definitions --lib source_project::scss:: -- --test-threads=1",
      "clippy -p vize_language_server --features experimental-verified-style-format --lib --no-deps",
      "test -p vize_language_server --features experimental-verified-style-format --lib source_project::style_format:: -- --test-threads=1",
      "test -p vize_language_server --features experimental-verified-style-format,experimental-style-lint-products,micro-profiling --lib source_project::style_format::composition:: -- --test-threads=1",
    ],
  },
  {
    id: "setup-code-actions",
    packages: ["vize_ir_l1", "vize_ir_l2", "vize_language_server"],
    env: largeStack,
    commands: [
      "clippy -p vize_language_server --features experimental-setup-actions,micro-profiling --lib --no-deps",
      "test -p vize_language_server --features experimental-setup-actions,micro-profiling --lib ide::code_action:: -- --test-threads=1",
    ],
  },
  {
    id: "style-modules",
    packages: [
      "vize_ir_l1",
      "vize_typechecker",
      "vize_content_mapper_typechecker",
      "vize_linter",
      "vize_language_server",
    ],
    env: largeStack,
    commands: [
      "clippy -p vize_linter --features observed-style-rules --lib --no-deps",
      "test -p vize_linter --features observed-style-rules --lib rules::css",
      "clippy -p vize_typechecker_projector -p vize_typechecker --features vize_typechecker/observed-style-modules --lib --no-deps",
      "test -p vize_typechecker_projector -p vize_content_mapper_typechecker -p vize_typechecker --features vize_typechecker/observed-style-modules --lib css_module",
      "test -p vize_ir_l1 --features observed-styles --lib css::lang::",
      "clippy -p vize_language_server --features experimental-style-lint-products,micro-profiling --lib --no-deps",
      "test -p vize_language_server --features experimental-style-lint-products,micro-profiling --lib css_module",
    ],
  },
  {
    id: "styled-projections",
    packages: [
      "vize_ir_l1",
      "vize_ir_l1_to_l2",
      "vize_compiler_emitter",
      "vize_typechecker",
      "vize_compiler_sfc",
    ],
    env: largeStack,
    commands: [
      "clippy -p vize_ir_l1 -p vize_ir_l1_to_l2 -p vize_compiler_emitter -p vize_typechecker_generator -p vize_typechecker_projector -p vize_typechecker -p vize_compiler_sfc --features vize_typechecker/original-style-binding-tests --lib --no-deps",
      "test -p vize_typechecker_projector -p vize_typechecker --features vize_typechecker/original-style-binding-tests --lib css_var_usage::",
      "test -p vize_typechecker --features original-style-binding-tests --test original_style_bindings -- --test-threads=1",
      "clippy -p vize_ir_l1 --features style-bindings --lib --no-deps",
      "test -p vize_ir_l1 --features style-bindings --lib css::bind::tests",
      "clippy -p vize_compiler_emitter --features vue-style-projection --lib --no-deps",
      "test -p vize_compiler_emitter --features vue-style-projection --test vue_projection",
      "clippy -p vize_typechecker --features styled-projection-tests --test styled_projection --example styled_projection_profile --no-deps",
      "test -p vize_typechecker_projector -p vize_typechecker --features vize_typechecker/styled-projection-tests --lib css_var_usage",
      "test -p vize_typechecker --features styled-projection-tests --test styled_projection",
    ],
  },
  {
    id: "template-passes",
    packages: [
      "vize_shared_lib",
      "vize_ir_l1",
      "vize_ir_l1_to_l2",
      "vize_ir_l2",
      "vize_ir_l3",
      "vize_linter",
    ],
    env: largeStack,
    commands: [
      "clippy -p vize_shared_lib --features streamed-pass-groups --lib --no-deps",
      "test -p vize_shared_lib --features streamed-pass-groups --lib pass::",
      "test -p vize_shared_lib --features streamed-pass-groups --test grouped_passes -- --test-threads=1",
      "test -p vize_ir_l3 --features streamed-pass-groups --test placement",
      "test -p vize_ir_l1 --features independent-template-block --doc CheckedTemplateBlock",
      "test -p vize_ir_l2 --features composed-template-analysis --lib lattice::composed::",
      "clippy -p vize_ir_l1_to_l2 --features original-template-queries --lib --no-deps",
      "test -p vize_ir_l1_to_l2 --features original-template-queries --test original_template_queries -- --test-threads=1",
      "clippy -p vize_ir_l1_to_l2 --features observed-template-passes --lib --no-deps",
      "test -p vize_ir_l1_to_l2 --features observed-template-passes --test observed_template_passes -- --test-threads=1",
      "test -p vize_ir_l1_to_l2 --features observed-template-passes --test cfg_complexity_oracle composed:: -- --test-threads=1",
      "clippy -p vize_linter --features original-template-lint --lib --no-deps",
      "test -p vize_linter --features original-template-lint --lib max_template_complexity::",
      "test -p vize_linter --features original-template-lint --test original_template_lint -- --test-threads=1",
    ],
  },
  {
    id: "template-tool-projections",
    packages: ["vize_ir_l1_to_l2", "vize_typechecker", "vize_language_server"],
    env: largeStack,
    commands: [
      "clippy -p vize_ir_l1_to_l2 --features template-operand-queries --lib --no-deps",
      "clippy -p vize_typechecker --features template-operand-projection --lib --no-deps",
      "clippy -p vize_language_server --features experimental-template-operand-products,micro-profiling --lib --no-deps",
      "test -p vize_typechecker --features template-operand-projection --lib projection::expr::",
      "test -p vize_language_server --features experimental-template-operand-products,micro-profiling --lib virtual_code::generator::",
      "test -p vize_language_server --features experimental-template-operand-products,micro-profiling --lib source_project::template_products::",
      "clippy -p vize_language_server --features experimental-template-operand-products,experimental-lexical-arrow-queries,micro-profiling --lib --no-deps",
      "test -p vize_language_server --features experimental-template-operand-products,experimental-lexical-arrow-queries,micro-profiling --lib source_project::template_products::",
    ],
  },
  {
    id: "versioned-fixes",
    packages: ["vize_shared_lib", "vize_ir_l1", "vize_language_server"],
    commands: [
      "clippy -p vize_shared_lib --lib --features positioned-edits --no-deps",
      "clippy -p vize_ir_l1 --lib --features positioned-edits --no-deps",
      "clippy -p vize_language_server --features experimental-versioned-fixes --test versioned_fix_publication --no-deps",
      "test -p vize_shared_lib --lib --features positioned-edits line_index::",
      "test -p vize_ir_l1 --lib --features positioned-edits,diagnostic-edit-selection edit::",
      "test -p vize_language_server --features experimental-versioned-fixes --lib source_project::edit_tests",
      "test -p vize_language_server --features experimental-versioned-fixes --test versioned_fix_publication",
    ],
  },
  {
    id: "windows-project-paths",
    packages: [
      "vize",
      "vize_typechecker",
      "vize_typechecker_session",
      "vize_linter",
      "vize_ir_l1",
      "vize_ir_l2",
      "vize_language_server",
    ],
    windows: true,
    runtime: true,
    env: { VIZE_TEST_REQUIRE_TSGO: "1" },
    commands: [
      "test -p vize_typechecker --lib batch::materialize_fs::",
      "test -p vize_typechecker --lib batch::virtual_project::tests::module_augmentations::type_reexport_stubs_load",
      "test -p vize_typechecker --lib batch::virtual_project::tests::workspace_package_dependency_shadows::linked_packages::",
      "test -p vize_typechecker_session --lib corsa_bridge::vue_dependencies_alias::context::cache::fingerprint::tests::",
      "test -p vize_linter --lib linter::corsa_session::paths",
      "test -p vize --test integration -- --exact check_removed_node_modules_package_cli::removing_a_package_between_checks_drops_its_stale_mirror_link check_removed_node_modules_package_cli::long_build_info_cache_survives_cold_warm_and_edited_checks check_workspace_package_links_cli::a_kept_cache_follows_added_renamed_and_deleted_components check_workspace_package_links_cli::a_package_that_imports_itself_by_name_keeps_one_identity lint_solution_tsconfig_cli::included_declarations_and_unimported_module_augmentations_join_the_lint_program lint_solution_tsconfig_cli::alias_augmentations_and_referencing_ambient_declarations_join_the_lint_program",
      "test -p vize_ir_l2 --features router-project-queries --test router_project_queries",
      "test -p vize_ir_l2 --features router-project-queries --lib framework::vue_router::path::tests::",
      "test -p vize_language_server --lib ide::ecosystem::router",
    ],
  },
];

/** Files whose change can alter what any row runs. */
export const rustFeatureLaneInputs: readonly string[] = [
  ".x/support/ci/rust-feature-tests.ts",
  ".x/support/ci/rust-feature-legacy.ts",
  ".x/support/ci/rust-feature-batches.ts",
  ".x/support/ci/job-packing.ts",
  ".x/ci/commands/rust-feature-tests.ts",
  ".x/ci/lib/RustFeatureTests.pkl",
  ".github/workflows/pr-rust-products.yml",
  ".github/workflows/01-rust-feature-tests.yml",
];

export function allRustFeatureRows(): RustFeatureMatrix {
  return rustFeatureMatrix(rustFeatureRows);
}

/**
 * Rows for one change. A lane edit or an unknown diff runs every row;
 * otherwise a row runs when the affected-crate closure reaches one of its crates.
 */
export function selectRustFeatureRows(
  paths: readonly string[],
  affectedPackages: readonly string[] | undefined,
): RustFeatureMatrix {
  if (paths.length === 0 || paths.some((file) => rustFeatureLaneInputs.includes(file)))
    return allRustFeatureRows();
  const affected = new Set(affectedPackages ?? []);
  return rustFeatureMatrix(
    rustFeatureRows.filter((row) => row.packages.some((name) => affected.has(name))),
  );
}

export function rustFeatureRow(id: string): RustFeatureRow {
  const row = rustFeatureRows.find((candidate) => candidate.id === id);
  if (row == null) throw new Error(`Unknown Rust feature row: ${id}`);
  return row;
}

/** Full Cargo argument lists for one row, in run order. */
export function rustFeatureCommands(row: RustFeatureRow): string[][] {
  return row.commands.map((command) => {
    const [subcommand, ...rest] = command.split(" ");
    const testArgs = rest.indexOf("--");
    const cargoArgs = testArgs < 0 ? rest : rest.slice(0, testArgs);
    const tail = testArgs < 0 ? [] : rest.slice(testArgs);
    const profile = cargoArgs.includes("--profile") ? [] : ["--profile", "ci"];
    const lints = subcommand === "clippy" ? ["--", "-D", "warnings"] : tail;
    return [subcommand!, "--locked", ...profile, ...cargoArgs, ...lints];
  });
}
