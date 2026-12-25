//! The configured rule's ordinary-script callback; no separate rule registration.

mod component;
mod mutations;
mod ownership;
mod targets;
#[cfg(test)]
mod tests;

use super::{META, NoMutatingPropsOptions};
use crate::script::{ScriptLintResult, ScriptRule, ScriptRuleMeta, SfcScriptContext};
use oxc_ast::ast::Program;
use oxc_semantic::SemanticBuilderReturn;
use vize_linter_rule::script_parses::BlockSemantic;

// Trait metadata projects the canonical rule metadata; it is never registered.
static SCRIPT_META: ScriptRuleMeta = ScriptRuleMeta {
    name: META.name,
    description: META.description,
    default_severity: META.default_severity,
};

#[derive(Default)]
pub(super) struct OptionsApiScript(NoMutatingPropsOptions);

impl From<NoMutatingPropsOptions> for OptionsApiScript {
    fn from(options: NoMutatingPropsOptions) -> Self {
        Self(options)
    }
}

impl std::ops::Deref for OptionsApiScript {
    type Target = NoMutatingPropsOptions;

    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

impl ScriptRule for OptionsApiScript {
    fn meta(&self) -> &'static ScriptRuleMeta {
        &SCRIPT_META
    }

    fn uses_ast(&self) -> bool {
        true
    }

    fn runs_on_script_setup(&self) -> bool {
        false
    }

    fn check_program<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        result: &mut ScriptLintResult,
    ) {
        if may_have_props(source) {
            self.check_options(program, source, offset, false, None, result);
        }
    }

    fn check_program_with_sfc<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        sfc: SfcScriptContext<'_>,
        result: &mut ScriptLintResult,
    ) {
        if !sfc.is_sfc || sfc.is_script_setup || !may_have_props(source) {
            return;
        }
        self.check_options(
            program,
            source,
            offset,
            true,
            sfc.semantic_of(program),
            result,
        );
    }
}

impl OptionsApiScript {
    fn check_options<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        allow_default: bool,
        shared: Option<&SemanticBuilderReturn<'a>>,
        result: &mut ScriptLintResult,
    ) {
        let context_suffix = if allow_default { " in <script>" } else { "" };
        let previous = result.diagnostics.len();
        let built = BlockSemantic::of(shared, program, true);
        let semantic = &built.semantic;
        for options in ownership::options(semantic, allow_default) {
            let props = component::prop_names(options);
            if props.is_empty() {
                continue;
            }
            component::visit_instance_functions(options, |function| {
                mutations::check(
                    function,
                    &props,
                    self.shallow_only,
                    semantic.scoping(),
                    offset,
                    context_suffix,
                    result,
                );
            });
            if let Some(setup) = component::setup_function(options) {
                for mutation in super::script_mutations::find_setup_parameter_mutations(
                    source,
                    semantic.scoping(),
                    setup.params,
                    setup.body,
                ) {
                    if self.shallow_only
                        && matches!(
                            mutation.kind,
                            super::script_mutations::ScriptPropMutationKind::Deep
                        )
                    {
                        continue;
                    }
                    result.add_diagnostic(
                        vize_linter_rule::diagnostic::LintDiagnostic::error(
                            META.name,
                            vize_shared_lib::cstr!(
                                "Unexpected mutation of prop '{}'{}",
                                mutation.target,
                                context_suffix
                            ),
                            offset as u32 + mutation.span.start,
                            offset as u32 + mutation.span.end,
                        )
                        .with_help(
                            "Use a local ref or emit an event instead of mutating props directly",
                        ),
                    );
                }
            }
        }
        if let Some(diagnostics) = result.diagnostics.get_mut(previous..) {
            diagnostics.sort_unstable_by_key(|diagnostic| (diagnostic.start, diagnostic.end));
        }
    }
}

/// A known runtime props declaration spells this key; escapes keep admission conservative.
pub(super) fn may_have_props(source: &str) -> bool {
    source.contains("props") || source.contains('\\')
}
