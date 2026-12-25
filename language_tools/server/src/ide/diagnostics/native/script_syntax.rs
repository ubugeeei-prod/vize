//! What a native pass may report for scripts the parser found errors in.

use oxc_allocator::Allocator;
use tower_lsp::lsp_types::{Diagnostic, Url};
use vize_compiler_sfc::SfcDescriptor;
use vize_semantic::script_parser::parse_program_for_analysis;
use vize_typechecker_session::corsa_bridge::DiagnosticPhase;

use super::{DiagnosticService, NativeDiagnostic, NativeFamily};
use crate::server::ServerState;

/// Who reports the syntax errors of the current script blocks.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ScriptSyntax {
    /// The script parser. An error of its own blocks the native family.
    Parser,
    /// The native checker, over the projection of a script the parser read.
    Native,
    /// The native checker, although no parse of a script block is left to
    /// analyze: the parser gave up on it, and it is not the unfinished member
    /// name or call the analysis repairs.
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
        let unparsed = state.documents.text_snapshot(uri).is_some_and(|source| {
            DiagnosticService::descriptor_for_collect(state, uri, &source)
                .is_ok_and(|descriptor| analysis_has_no_parse(&descriptor))
        });
        if unparsed {
            Self::NativeUnparsed
        } else {
            Self::Native
        }
    }

    pub(crate) fn is_native(self) -> bool {
        self != Self::Parser
    }

    /// For [`Self::NativeUnparsed`], the checker findings carried from the
    /// last pass over a script that had a parse, moved with the edits since.
    pub(crate) fn carried(self, state: &ServerState, uri: &Url) -> Vec<NativeDiagnostic> {
        if self != Self::NativeUnparsed {
            return Vec::new();
        }
        let documents = &state.documents;
        let carried = documents
            .version(uri)
            .and_then(|version| documents.carried_native(uri, version));
        carried.map_or_else(Vec::new, |family| {
            let mut findings = family.diagnostics;
            findings.retain(|finding| {
                matches!(
                    finding.phase,
                    DiagnosticPhase::Semantic
                        | DiagnosticPhase::Suggestion
                        | DiagnosticPhase::Declaration
                )
            });
            findings
        })
    }
}

/// Whether the parse the script analysis reads, repaired where it can be,
/// still holds no program for a script block.
fn analysis_has_no_parse(descriptor: &SfcDescriptor<'_>) -> bool {
    [descriptor.script.as_ref(), descriptor.script_setup.as_ref()]
        .into_iter()
        .flatten()
        .any(|block| {
            let lang = block.lang.as_deref();
            super::super::collectors::script_source_type(lang).is_some_and(|source_type| {
                let allocator = Allocator::default();
                parse_program_for_analysis(&allocator, &block.content, source_type).panicked
            })
        })
}

impl NativeFamily {
    /// The family of a native pass that answered for the current text.
    ///
    /// For [`ScriptSyntax::NativeUnparsed`] only the checker's syntax errors
    /// are findings of this pass, and `carried` ([`ScriptSyntax::carried`])
    /// stands for the rest until the script has a parse again. Without a
    /// syntax error the family does not own the script syntax, so the script
    /// parser keeps its error. Disclosures are not checker findings and
    /// always stay.
    pub(crate) fn answered(
        mut checker: Vec<NativeDiagnostic>,
        disclosures: Vec<Diagnostic>,
        script: ScriptSyntax,
        carried: Vec<NativeDiagnostic>,
    ) -> Self {
        let mut owns_script_syntax = true;
        if script == ScriptSyntax::NativeUnparsed {
            checker.retain(|finding| finding.phase == DiagnosticPhase::Syntactic);
            owns_script_syntax = !checker.is_empty();
            checker.extend(carried);
        }
        checker.extend(disclosures.into_iter().map(NativeDiagnostic::from));
        Self {
            diagnostics: checker,
            owns_script_syntax,
        }
    }
}
