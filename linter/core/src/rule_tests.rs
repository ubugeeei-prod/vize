//! Tests of what rules receive that need the engine or a built-in rule.

mod directive_storage;
mod eslint_vue_aliases;
#[expect(clippy::string_slice, reason = "tests assert by panicking")]
mod markup;
mod native_component_name;
mod native_event;
mod native_sfc;
mod native_sfc_template;
mod native_template;
mod project_directives;
