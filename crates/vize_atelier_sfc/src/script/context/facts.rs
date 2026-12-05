//! Private analysis results keep compiler options out of the public context shape.
use oxc_ast::ast::Program;
use oxc_span::Span;

use super::{DuplicateModelName, ScriptCompileContext};
use crate::types::PropsDestructure;

#[derive(Default)]
pub(crate) struct ScriptAnalysisFacts {
    pub(crate) props_destructure: PropsDestructure,
    pub(crate) props_destructure_span: Option<Span>,
    pub(crate) invalid_with_defaults: Option<Span>,
    pub(crate) duplicate_model_name: Option<DuplicateModelName>,
}

impl ScriptCompileContext {
    pub(crate) fn analyze_checked(&mut self, mode: PropsDestructure) -> ScriptAnalysisFacts {
        let source = std::mem::take(&mut self.source);
        let facts = self.analyze_for_target(None, &source, false, mode);
        self.source = source;
        facts
    }

    /// Analyze the retained program, or parse once when none is available.
    pub(crate) fn analyze_for_target(
        &mut self,
        program: Option<&Program<'_>>,
        source: &str,
        vapor: bool,
        mode: PropsDestructure,
    ) -> ScriptAnalysisFacts {
        let mut facts = ScriptAnalysisFacts {
            props_destructure: mode,
            ..Default::default()
        };
        match program {
            Some(program) => self.process_program(program, source, vapor, &mut facts),
            None => self.parse_with_oxc(source, vapor, &mut facts),
        }
        self.bindings.is_script_setup = true;
        facts
    }
}
