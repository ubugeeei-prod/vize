//! An authenticated empty declaration query needs no second module parse.
use super::{ScriptModulePlan, ScriptParses, collect_script_module_plan};
use crate::virtual_ts::types::VirtualTsGenerationOptions;

#[inline]
pub(super) fn collect(
    parses: Option<&ScriptParses<'_>>,
    script: &str,
    recover_lone_setup: bool,
    generation: VirtualTsGenerationOptions<'_>,
) -> ScriptModulePlan {
    if generation
        .original_imports
        .and_then(|original| original.whitespace_source())
        .is_some_and(|original| core::ptr::eq(original, script))
    {
        // No statements, directives, comments or hashbang can contribute a
        // module span, type binding, reference, TSX arrow or literal line. The
        // source is complete and contains no grammar-dependent token. This
        // derives empty facts; it never substitutes the original Program for
        // the collector's distinct Module grammar. The caller still applies
        // the existing descriptor-owned syntax-boundary override.
        return ScriptModulePlan {
            complete_type_bindings: true,
            ..ScriptModulePlan::default()
        };
    }
    collect_script_module_plan(parses, script, recover_lone_setup)
}
