//! Typed macro defaults, including types declared in a sibling script block.

use oxc_ast::ast::Program;

use super::{LintDiagnostic, META, ScriptLintResult};
use crate::rules::script::props_emits::typed_prop_defaults::collect_setup_props_with_types;

pub(super) fn check<'a>(
    program: &'a Program<'a>,
    source: &str,
    offset: usize,
    sibling: Option<(&'a Program<'a>, usize)>,
    resolved_type_world: Option<&vize_semantic::types::ResolvedTypeWorld>,
    result: &mut ScriptLintResult,
) {
    for declaration in
        collect_setup_props_with_types(program, source, offset, sibling, resolved_type_world)
    {
        for prop in declaration.typed.iter().filter(|prop| prop.required) {
            for (default, default_offset) in declaration.default_spans(&prop.name) {
                let base = prop.offset as u32;
                let default_base = default_offset as u32;
                result.add_diagnostic(
                    LintDiagnostic::error(
                        META.name,
                        vize_shared_lib::cstr!(
                            "Prop '{}' is required but also declares a default",
                            prop.name
                        ),
                        base + prop.span.start,
                        base + prop.span.end,
                    )
                    .with_label(
                        "marked required here",
                        base + prop.key_span.start,
                        base + prop.key_span.end,
                    )
                    .with_label(
                        "default declared here",
                        default_base + default.start,
                        default_base + default.end,
                    )
                    .with_help("Make the typed prop optional with `?` or remove the default."),
                );
            }
        }
    }
}
