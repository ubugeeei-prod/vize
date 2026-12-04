//! What a native pass may report for scripts the parser found errors in.

use oxc_allocator::Allocator;
use oxc_parser::Parser;
use tower_lsp::lsp_types::{Diagnostic, Url};
use vize_atelier_sfc::SfcDescriptor;
use vize_canon::corsa_bridge::DiagnosticPhase;

use super::{DiagnosticService, NativeDiagnostic, NativeFamily};
use crate::server::ServerState;

/// Who reports the syntax errors of the current script blocks.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ScriptSyntax {
    /// The script parser. An error of its own blocks the native family.
    Parser,
    /// The native checker, over the projection of a script the parser read.
    Native,
    /// The native checker, although the parser gave up on a script block.
    ///
    /// Such a block has no known bindings: the projection declares its
    /// imported components a second time and reads its refs unwrapped, so the
    /// checks it carries do not describe this component.
    NativeUnparsed,
}

impl ScriptSyntax {
    /// `native` is [`super::native_script_syntax`] for the same text.
    pub(crate) fn of(state: &ServerState, uri: &Url, native: bool) -> Self {
        if !native {
            return Self::Parser;
        }
        let gives_up = state.documents.text_snapshot(uri).is_some_and(|source| {
            DiagnosticService::descriptor_for_collect(state, uri, &source)
                .is_ok_and(|descriptor| parser_gives_up(&descriptor))
        });
        if gives_up {
            Self::NativeUnparsed
        } else {
            Self::Native
        }
    }

    pub(crate) fn is_native(self) -> bool {
        self != Self::Parser
    }
}

fn parser_gives_up(descriptor: &SfcDescriptor<'_>) -> bool {
    [descriptor.script.as_ref(), descriptor.script_setup.as_ref()]
        .into_iter()
        .flatten()
        .any(|block| {
            let lang = block.lang.as_deref();
            super::super::collectors::script_source_type(lang).is_some_and(|source_type| {
                let allocator = Allocator::default();
                Parser::new(&allocator, &block.content, source_type)
                    .parse()
                    .panicked
            })
        })
}

impl NativeFamily {
    /// The family of a native pass that answered for the current text.
    ///
    /// For [`ScriptSyntax::NativeUnparsed`] only the checker's syntax errors
    /// are findings. Without one the family does not own the script syntax,
    /// so the script parser keeps its error. Disclosures are not checker
    /// findings and always stay.
    pub(crate) fn answered(
        mut checker: Vec<NativeDiagnostic>,
        disclosures: Vec<Diagnostic>,
        script: ScriptSyntax,
    ) -> Self {
        let mut owns_script_syntax = true;
        if script == ScriptSyntax::NativeUnparsed {
            checker.retain(|finding| finding.phase == DiagnosticPhase::Syntactic);
            owns_script_syntax = !checker.is_empty();
        }
        checker.extend(disclosures.into_iter().map(NativeDiagnostic::from));
        Self {
            diagnostics: checker,
            owns_script_syntax,
        }
    }
}
