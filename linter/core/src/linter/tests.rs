use super::Linter;
use crate::LintPreset;
use vize_shared_lib::{Allocator, ToCompactString};

mod additional_rules;
mod basic;
mod basic_precise_suppression;
mod css;
mod directives;
mod dynamic_component;
mod jsx;
mod jsx_deprecated_attr;
mod jsx_fallback;
mod jsx_heading_has_content;
mod jsx_heading_levels;
mod jsx_iframe_has_title;
mod jsx_interactive_supports_focus;
mod jsx_media_has_caption;
mod jsx_mouse_events_have_key_events;
mod jsx_no_aria_hidden_on_focusable;
mod jsx_no_bare_strings_in_template;
mod jsx_no_boolean_attr_value;
mod jsx_no_consecutive_br;
mod jsx_no_dupe_style_properties;
mod jsx_no_duplicate_class;
mod jsx_no_duplicate_dt;
mod jsx_no_i_for_icon;
mod jsx_no_inline_style;
mod jsx_no_multi_spaces;
mod jsx_no_redundant_roles;
mod jsx_no_role_presentation_on_focusable;
mod jsx_no_textarea_mustache;
mod jsx_placeholder_label_option;
mod jsx_require_datetime;
mod jsx_streaming;
mod jsx_use_list;
mod markup_entry;
mod musea;
mod no_inline_config;
mod no_mutating_props;
mod no_top_level_ref;
mod no_unused_components;
mod nuxt;
mod nuxt_config_order;
mod nuxt_prefer_nuxt_link;
mod output_policy;
mod plugin_suppressions;
mod prop_style_policy;
mod recovered_parse_analysis;
mod relief_parity;
mod script;
mod script_jsx_parity;
#[cfg(not(target_arch = "wasm32"))]
mod script_template_ast;
mod severity_overrides;
mod sfc;
mod table_section_cells;
mod typed_prop_defaults;
mod typescript_only_script_rules;
mod v_for_unused_vars;
mod vue_script_suppressions;

/// Keep temporary checker projects under the workspace so TypeScript can resolve
/// its packages, outside the crate sources swept by the repository corpus.
pub(super) fn scratch_project_root() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(2)
        .expect("Patina lives under the workspace crates directory")
        .join("target/vize-tests")
}
