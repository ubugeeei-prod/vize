/** The legacy library surfaces and their complete projection integration matrix. */
export const legacyLanguageServerCommands = [
  "clippy -p vize_canon --features legacy --lib",
  "clippy -p vize_maestro --features legacy --all-targets",
  "test -p vize_canon --features legacy --lib corsa_bridge::vue_document_package_tests::symlink_workspace::",
  "test -p vize_canon --features legacy --lib batch::virtual_project::materialize::alias_transition_tests::",
  "test -p vize_canon --features legacy --lib corsa_bridge::vue_dependencies_alias::context::cache::tests::",
  "test -p vize_canon --features legacy --lib corsa_bridge::vue_document::build::tests::",
  "test -p vize_canon --features legacy --lib lsp_client::editor_lsp::completion_resolve::issued::tests::",
  "test -p vize_canon --features legacy --lib corsa_bridge::bridge::initial_diagnostics::tests::",
  "test -p vize_maestro --features legacy --lib server::initial_diagnostics::",
  "test -p vize_maestro --features legacy --lib server::native_requests::",
  "test -p vize_maestro --features legacy --lib server::state::project_contexts::",
  "test -p vize_maestro --features legacy --lib server::importers::canonical::tests::",
  "test -p vize --features legacy --test integration -- lsp_completion_sibling_overlay_cli::",
  "test -p vize --features legacy --test integration -- lsp_symlink_workspace_staging_cli::original_include_and_open_order_controls_keep_all_authored_bytes",
  "test -p vize --features profiling --test integration -- lsp_component_attribute_authority_cli::library_refusal::original_emit_string_keeps_atomic_owned_updates_and_unsafe_name_refusals_without_file_writes --exact",
  "test -p vize_maestro --features legacy --test davinci_ts40_projection",
] as const;
