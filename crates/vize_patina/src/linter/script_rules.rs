use super::{LintResult, Linter, severity::append_with_rule_overrides};
use crate::rules::script::{
    EmitsModuleScript, NoDupeKeysModuleScript, ScriptLintResult, ScriptRule, SfcScriptContext,
    script_source_type,
};
use crate::script_pass::{PassRule, ScriptPass};
use oxc_allocator::Allocator;
use oxc_ast::ast::Program;
use oxc_parser::Parser;
use vize_atelier_sfc::{SfcDescriptor, SfcParseOptions, parse_sfc};
use vize_l0::profile;

mod html_scripts;
pub(crate) mod native;
mod prefilter;
mod registered_modules;
mod registry;
mod sfc;
pub(crate) use sfc::{
    append_builtin_script_diagnostics, append_builtin_script_diagnostics_with_template_context,
};
mod template_context;

#[cfg(test)]
mod deep_props_dispatch_tests;
#[cfg(test)]
mod dupe_keys_dispatch_tests;
#[cfg(test)]
mod jsx_dispatch_tests;
#[cfg(test)]
mod runtime_props_dispatch_tests;
#[cfg(test)]
mod setup_emits_dispatch_tests;

use html_scripts::extract_inline_scripts;
use prefilter::{
    BlockMarkers, is_jsx_filename, is_typescript_filename, script_rule_applies_to_filename,
    script_rule_applies_to_language, script_rule_applies_to_module, script_rule_may_match_in,
};
pub use registry::BuiltinScriptRuleMeta;
use registry::{
    ALL_BUILTIN_SCRIPT_RULE_NAMES, BUILTIN_SCRIPT_RULES, BuiltinScriptRuleEntry, RULE_NO_DUPE_KEYS,
    RULE_NO_DUPLICATE_ATTR_INHERITANCE, RULE_NO_GET_CURRENT_INSTANCE, RULE_NO_NEXT_TICK,
    RULE_NO_REQUIRED_PROP_WITH_DEFAULT, RULE_RETURN_IN_EMITS_VALIDATOR,
};

#[cfg(test)]
use registry::OPT_IN_SCRIPT_RULE_NAMES;

/// Vapor-only script rules run on Vapor components, or anywhere when named
/// explicitly. Presets alone never apply them to vdom code.
pub(crate) const VAPOR_ONLY_SCRIPT_RULES: &[&str] =
    &[RULE_NO_GET_CURRENT_INSTANCE, RULE_NO_NEXT_TICK];

/// Return metadata for all built-in script rules in canonical registry order.
pub fn builtin_script_rules() -> Vec<BuiltinScriptRuleMeta> {
    BUILTIN_SCRIPT_RULES
        .iter()
        .map(|entry| entry.meta())
        .collect()
}

#[inline]
pub(crate) const fn all_builtin_script_rule_names() -> &'static [&'static str] {
    ALL_BUILTIN_SCRIPT_RULE_NAMES
}

pub(crate) fn builtin_script_rule_names_for_preset(preset: &str) -> Vec<&'static str> {
    BUILTIN_SCRIPT_RULES
        .iter()
        .filter(|entry| entry.presets.contains(&preset))
        .map(|entry| entry.rule_name)
        .collect()
}

#[cfg(test)]
#[inline]
pub(crate) const fn opt_in_script_rule_names() -> &'static [&'static str] {
    OPT_IN_SCRIPT_RULE_NAMES
}

#[inline]
pub(crate) fn has_active_builtin_script_rules(linter: &Linter) -> bool {
    active_builtin_script_rule_entries(linter, true)
        .next()
        .is_some()
}

/// Whether an active script rule needs the SFC's cross-file macro type world.
pub(crate) fn has_resolved_macro_type_demand(linter: &Linter) -> bool {
    const RULES: &[&str] = &[
        RULE_NO_DUPE_KEYS,
        RULE_NO_REQUIRED_PROP_WITH_DEFAULT,
        "script/no-boolean-default",
        "script/require-default-prop",
        "script/no-reserved-keys",
        "script/no-unused-emit-declarations",
        "script/require-explicit-emits",
        "script/require-explicit-slots",
        "script/require-valid-default-prop",
    ];
    active_builtin_script_rule_entries(linter, true).any(|entry| RULES.contains(&entry.rule_name))
}

/// Whether an active script rule reads which script names the template side
/// uses. The SFC's binding analysis records them only on this demand.
pub(crate) fn has_template_read_demand(linter: &Linter) -> bool {
    const RULE: &str = "script/consistent-type-imports";
    linter.script_rules.contains(&RULE) && linter.is_rule_enabled(RULE)
}

fn active_builtin_script_rule_entries(
    linter: &Linter,
    vapor_component: bool,
) -> impl Iterator<Item = &'static BuiltinScriptRuleEntry> + '_ {
    linter
        .script_rules
        .iter()
        .copied()
        .filter(|rule_name| linter.is_rule_enabled(rule_name))
        .filter(move |rule_name| {
            vapor_component
                || !VAPOR_ONLY_SCRIPT_RULES.contains(rule_name)
                || linter.explicit_vapor_rules.contains(rule_name)
        })
        .filter_map(builtin_script_rule_entry)
}

/// Only the static native builtin can gain scriptless template execution.
/// Configured script overrides and registered namesakes retain their existing callbacks.
fn has_scriptless_attrs_inheritance(linter: &Linter, filename: &str) -> bool {
    !linter
        .script_rule_overrides
        .contains_key(RULE_NO_DUPLICATE_ATTR_INHERITANCE)
        && !linter.registry.has_rule(RULE_NO_DUPLICATE_ATTR_INHERITANCE)
        && script_rule_applies_to_filename(RULE_NO_DUPLICATE_ATTR_INHERITANCE, filename)
        && active_builtin_script_rule_entries(linter, true)
            .any(|entry| entry.rule_name == RULE_NO_DUPLICATE_ATTR_INHERITANCE)
}

fn builtin_script_rule_entry(rule_name: &str) -> Option<&'static BuiltinScriptRuleEntry> {
    BUILTIN_SCRIPT_RULES
        .iter()
        .find(|entry| entry.rule_name == rule_name)
}

#[inline]
pub(crate) fn parse_sfc_for_lint<'a>(
    source: &'a str,
    filename: &str,
) -> Result<SfcDescriptor<'a>, vize_atelier_sfc::SfcError> {
    profile!(
        "patina.sfc.parse_for_lint",
        parse_sfc(
            source,
            SfcParseOptions {
                filename: filename.into(),
                ..Default::default()
            }
        )
    )
}

/// Resolve the rule instance to run for `entry`: a project-configured override
/// when present, otherwise the static registry singleton.
#[inline]
fn resolved_rule<'a>(
    linter: &'a Linter,
    entry: &'a BuiltinScriptRuleEntry,
) -> &'a dyn crate::rules::script::ScriptRule {
    match linter.script_rule_overrides.get(entry.rule_name) {
        Some(rule) => rule.as_ref(),
        None => entry.rule,
    }
}

/// A configured override bypasses the byte prefilter: its deny list may name
/// identifiers unknown to that prefilter, so overridden rules always parse the block.
#[inline]
fn entry_may_match(
    linter: &Linter,
    entry: &BuiltinScriptRuleEntry,
    markers: &BlockMarkers<'_>,
    filename: &str,
) -> bool {
    script_rule_applies_to_filename(entry.rule_name, filename)
        && script_rule_applies_to_module(entry.rule_name, markers, filename)
        && (linter.script_rule_overrides.contains_key(entry.rule_name)
            || script_rule_may_match_in(entry.rule_name, markers))
}

/// Script rule runs of one source, merged in rule order once the rules that
/// share a traversal ([`ScriptPass`]) have run over their program.
pub(super) struct RuleRuns<'a> {
    runs: Vec<RuleRun>,
    /// One pass per program for rules reading only enter events, which replay
    /// just their kinds from the block's index, and one for rules reading
    /// tree order, which replay every node.
    passes: Vec<(&'a Program<'a>, bool, ScriptPass<'a>)>,
    /// The SFC's script parses, which hold each block's shared node index.
    scripts: Option<&'a dyn crate::linter::sfc_scripts::ScriptParses>,
}

enum RuleRun {
    Done(ScriptLintResult),
    /// The next result of the pass over `passes[index]`.
    Pass(usize),
}

impl<'a> RuleRuns<'a> {
    pub(super) fn new() -> Self {
        Self {
            runs: Vec::new(),
            passes: Vec::new(),
            scripts: None,
        }
    }

    fn done(&mut self, lint: ScriptLintResult) {
        self.runs.push(RuleRun::Done(lint));
    }

    fn defer(
        &mut self,
        program: &'a Program<'a>,
        scripts: Option<&'a dyn crate::linter::sfc_scripts::ScriptParses>,
        rule: PassRule<'a>,
    ) {
        self.scripts = self.scripts.or(scripts);
        let tree_order = rule.reads_tree_order();
        let index = match self
            .passes
            .iter()
            .position(|(pass_program, pass_order, _)| {
                std::ptr::eq(*pass_program, program) && *pass_order == tree_order
            }) {
            Some(index) => index,
            None => {
                self.passes.push((program, tree_order, ScriptPass::new()));
                self.passes.len() - 1
            }
        };
        if let Some((_, _, pass)) = self.passes.get_mut(index) {
            pass.add(rule);
            self.runs.push(RuleRun::Pass(index));
        }
    }

    /// Run the shared traversals, then merge every result in rule order.
    pub(super) fn finish(self, linter: &Linter, result: &mut LintResult) {
        let scripts = self.scripts;
        let mut passes: Vec<_> = self
            .passes
            .into_iter()
            .map(|(program, _, pass)| {
                let index = scripts.and_then(|scripts| scripts.index_of(program));
                profile!(
                    "patina.script_rule.pass",
                    pass.run_in(index, crate::script_pass::Root::Program(program))
                )
                .into_iter()
            })
            .collect();
        for run in self.runs {
            match run {
                RuleRun::Done(lint) => merge_script_result(linter, result, lint),
                RuleRun::Pass(index) => {
                    if let Some(lint) = passes.get_mut(index).and_then(Iterator::next) {
                        merge_script_result(linter, result, lint);
                    }
                }
            }
        }
    }
}

/// Run a single built-in script rule against a script block.
///
/// AST rules consume the shared parse when available and receive the
/// cross-block `sfc` context (empty outside SFC linting); rules with a
/// [`ScriptRule::pass_rule`] join that program's shared traversal. Byte rules
/// run their source-level `check`, preserving the same rule-major ordering.
#[expect(clippy::too_many_arguments, reason = "explicit per-block state")]
fn run_builtin_script_rule<'a>(
    entry: &BuiltinScriptRuleEntry,
    rule: &'a dyn crate::rules::script::ScriptRule,
    source: &'a str,
    offset: usize,
    parsed: Option<&'a oxc_parser::ParserReturn<'a>>,
    sfc: SfcScriptContext<'a>,
    emits_module: Option<EmitsModuleScript<'_>>,
    dupe_module: Option<NoDupeKeysModuleScript<'_>>,
    runtime_props_eligible: bool,
    runs: &mut RuleRuns<'a>,
) {
    if !script_rule_applies_to_language(entry.rule_name, sfc.typescript) {
        return;
    }
    let mut lint = ScriptLintResult::default();
    if rule.uses_ast() {
        let Some(parsed) = parsed else {
            return;
        };
        if parsed.panicked || !parsed.diagnostics.is_empty() {
            return;
        }
        if let Some(module) =
            emits_module.filter(|_| entry.rule_name == RULE_RETURN_IN_EMITS_VALIDATOR)
        {
            if let Some(rule) = rule.as_setup_emits_validator() {
                profile!(
                    entry.profile_name,
                    rule.check_setup_with_module(
                        &parsed.program,
                        source,
                        offset,
                        module,
                        &mut lint
                    )
                );
            }
        } else if let Some(module) = dupe_module.filter(|_| entry.rule_name == RULE_NO_DUPE_KEYS)
            && let Some(dupe_rule) = rule.as_setup_dupe_keys()
        {
            profile!(
                entry.profile_name,
                dupe_rule.check_setup_with_module(
                    &parsed.program,
                    source,
                    offset,
                    module,
                    sfc,
                    &mut lint
                )
            );
        } else if let Some(props_rule) = rule.as_setup_props_destructure()
            && entry.rule_name == props_rule.meta().name
        {
            if runtime_props_eligible {
                profile!(
                    entry.profile_name,
                    props_rule.check_setup(&parsed.program, source, offset, &mut lint)
                );
            }
        } else if runtime_props_eligible
            && entry.rule_name == RULE_NO_REQUIRED_PROP_WITH_DEFAULT
            && let Some(props_rule) = rule.as_setup_props_defaults()
        {
            profile!(entry.profile_name, {
                rule.check_program_with_sfc(&parsed.program, source, offset, sfc, &mut lint);
                props_rule.check_setup_runtime(&parsed.program, offset, &mut lint);
            });
        } else if let Some(pass_rule) = rule.pass_rule(&parsed.program, source, offset, sfc) {
            runs.defer(&parsed.program, sfc.scripts, pass_rule);
            return;
        } else {
            profile!(
                entry.profile_name,
                rule.check_program_with_sfc(&parsed.program, source, offset, sfc, &mut lint)
            );
        }
    } else {
        profile!(entry.profile_name, rule.check(source, offset, &mut lint));
    }
    runs.done(lint);
}

pub(crate) fn append_builtin_script_diagnostics_from_html(
    linter: &Linter,
    source: &str,
    result: &mut LintResult,
) {
    if linter.script_rules.is_empty() || !has_active_builtin_script_rules(linter) {
        return;
    }

    for (script, offset) in extract_inline_scripts(source) {
        append_builtin_script_rules_for_source(linter, script, offset, result);
    }
}

fn merge_script_result(linter: &Linter, result: &mut LintResult, script_result: ScriptLintResult) {
    let overrides = &linter.severity_overrides;
    append_with_rule_overrides(result, script_result.diagnostics, overrides);
}

/// Run every enabled built-in script rule against a single script block.
///
/// Mirrors the previous per-rule flow exactly: each rule is gated on
/// `is_rule_enabled` + `script_rules.contains` and on its `script_rule_may_match`
/// byte prefilter, runs into its own [`ScriptLintResult`], and is merged in the
/// original rule order. Active AST rules share one oxc parse; byte rules run
/// directly against the source.
pub(crate) fn append_builtin_script_rules_for_source(
    linter: &Linter,
    source: &str,
    offset: usize,
    result: &mut LintResult,
) {
    append_script_rules_for_source(linter, source, offset, false, result);
}

/// Run configured module callbacks beside built-ins over the same source parse.
pub(crate) fn append_module_script_rules_for_source(
    linter: &Linter,
    source: &str,
    offset: usize,
    result: &mut LintResult,
) {
    append_script_rules_for_source(linter, source, offset, true, result);
}

fn append_script_rules_for_source(
    linter: &Linter,
    source: &str,
    offset: usize,
    module: bool,
    result: &mut LintResult,
) {
    // Resolve the byte prefilters once. The previous three-pass flow scanned
    // the same source to decide whether any rule matched, whether an AST was
    // needed, and again before dispatching every rule. Presets grow over time,
    // so that repeated fixed cost showed up even on clean files.
    let markers = BlockMarkers::new(source);
    let matching: Vec<_> = active_builtin_script_rule_entries(linter, linter.vapor_mode)
        .filter(|entry| entry_may_match(linter, entry, &markers, result.filename.as_str()))
        .collect();
    let module_rules: Vec<_> = if module {
        registered_modules::active(linter, source).collect()
    } else {
        Vec::new()
    };
    if matching.is_empty() && module_rules.is_empty() {
        return;
    }

    let allocator = Allocator::default();
    // A `.jsx` / `.tsx` module needs the JSX dialect: parsed without it, its
    // first element is a syntax error and every AST rule loses the file.
    let jsx_file = is_jsx_filename(result.filename.as_str());
    let needs_ast = !module_rules.is_empty()
        || matching
            .iter()
            .any(|entry| resolved_rule(linter, entry).uses_ast());
    let parsed = needs_ast.then(|| {
        profile!(
            "patina.script_rule.parse",
            Parser::new(&allocator, source, script_source_type().with_jsx(jsx_file)).parse()
        )
    });

    let mut runs = RuleRuns::new();
    for entry in matching {
        let rule = resolved_rule(linter, entry);
        // Standalone and inline HTML scripts have no SFC template.
        run_builtin_script_rule(
            entry,
            rule,
            source,
            offset,
            parsed.as_ref(),
            SfcScriptContext {
                is_jsx_file: jsx_file,
                typescript: is_typescript_filename(result.filename.as_str()),
                typescript_jsx: result.filename.ends_with(".tsx"),
                ..SfcScriptContext::default()
            },
            None,
            None,
            false,
            &mut runs,
        );
    }
    runs.finish(linter, result);
    registered_modules::run(
        linter,
        &module_rules,
        source,
        offset,
        parsed.as_ref(),
        result,
    );
}
