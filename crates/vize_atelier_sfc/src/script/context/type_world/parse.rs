//! Compatibility entry points; grammar observation belongs to L1-to-L2.
use oxc_span::SourceType;
use vize_carton::{CompactString, FxHashSet};
use vize_l1::embed::shared_program::{ScriptParses, with_shared_parse};
use vize_l2::analysis::type_world::TypeModule;
pub(super) fn parse_module(
    source: &str,
    source_type: SourceType,
) -> (TypeModule, FxHashSet<CompactString>) {
    vize_l1_to_l2::script_type_module::parse_compatibility_module(source, source_type)
}
pub(super) fn parse_shared_module(
    parses: Option<&ScriptParses<'_>>,
    source: &str,
    source_type: SourceType,
) -> (TypeModule, FxHashSet<CompactString>) {
    with_shared_parse(parses, source, source_type, |parsed| {
        vize_l1_to_l2::script_type_module::compatibility_module_from_parse(source, parsed)
    })
}
