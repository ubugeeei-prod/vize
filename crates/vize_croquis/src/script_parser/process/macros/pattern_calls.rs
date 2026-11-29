use oxc_ast::ast::Expression;

use crate::macros::{DEFINE_ART, DEFINE_ART_META, WITH_DEFAULTS};
use crate::script_parser::ScriptParseResult;
use crate::script_parser::extract::{extract_call_expression, process_call_expression};

/// Vue macros belong to their initializer, independently of the object pattern.
/// Musea keeps its existing declaration shapes; props keep their binding policy.
pub(super) fn process(
    result: &mut ScriptParseResult,
    init: Option<&Expression<'_>>,
    is_define_props: bool,
    source: &str,
) {
    let Some(call) = init.and_then(extract_call_expression) else {
        return;
    };
    if let Expression::Identifier(id) = &call.callee {
        match id.name.as_str() {
            DEFINE_ART | DEFINE_ART_META => return,
            WITH_DEFAULTS if !is_define_props => return,
            _ => {}
        }
    }
    process_call_expression(result, call, source);
}
