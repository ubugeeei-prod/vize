//! Standalone callbacks borrowed from the actual configured facade instances.

use super::{LintResult, Linter, merge_script_result};
use crate::rules::script::{ScriptLintResult, ScriptRule};
use oxc_parser::ParserReturn;
use vize_shared_lib::profile;

pub(super) fn active<'a>(
    linter: &'a Linter,
    source: &'a str,
) -> impl Iterator<Item = &'a dyn ScriptRule> + 'a {
    linter.registry.rules().iter().filter_map(move |rule| {
        let name = rule.meta().name;
        if !linter.is_rule_enabled(name) {
            return None;
        }
        let script = rule.as_module_script_rule(source)?;
        (script.uses_ast() && script.meta().name == name).then_some(script)
    })
}

pub(super) fn run(
    linter: &Linter,
    rules: &[&dyn ScriptRule],
    source: &str,
    offset: usize,
    parsed: Option<&ParserReturn<'_>>,
    result: &mut LintResult,
) {
    let Some(parsed) = parsed.filter(|parsed| !parsed.panicked && parsed.diagnostics.is_empty())
    else {
        return;
    };
    for rule in rules {
        let mut lint = ScriptLintResult::default();
        profile!(
            "patina.script_rule.registered_module",
            rule.check_module_program(
                &parsed.program,
                source,
                offset,
                crate::rules::script::ModuleScriptContext {
                    filename: result.filename.as_str(),
                    help_level: linter.help_level,
                },
                &mut lint
            )
        );
        merge_script_result(linter, result, lint);
    }
}
