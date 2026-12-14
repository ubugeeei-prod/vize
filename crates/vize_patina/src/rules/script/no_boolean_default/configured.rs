use super::{META, ScriptLintResult, ScriptRule, ScriptRuleMeta, SfcScriptContext, check};
use oxc_ast::ast::Program;
use vize_l0::config::BooleanDefaultPolicy;

pub(super) fn rule(policy: BooleanDefaultPolicy) -> impl ScriptRule {
    ConfiguredNoBooleanDefault(policy)
}

struct ConfiguredNoBooleanDefault(BooleanDefaultPolicy);

impl ScriptRule for ConfiguredNoBooleanDefault {
    fn meta(&self) -> &'static ScriptRuleMeta {
        &META
    }
    fn uses_ast(&self) -> bool {
        true
    }
    fn check_program<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        result: &mut ScriptLintResult,
    ) {
        check(
            program,
            source,
            offset,
            SfcScriptContext::default(),
            result,
            self.0,
        );
    }
    fn check_program_with_sfc<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        sfc: SfcScriptContext<'_>,
        result: &mut ScriptLintResult,
    ) {
        check(program, source, offset, sfc, result, self.0);
    }
}
