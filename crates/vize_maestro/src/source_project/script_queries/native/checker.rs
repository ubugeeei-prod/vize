//! Compose native editor reads with Canon's original checking grammar.
use super::{
    AuthoredProgram, NativeSfcObservation, ScriptQueryProducts, ScriptQueryRefusal, ServerState,
    SourceSnapshot, matching_script, script_frame,
};
use oxc_span::SourceType;
use vize_canon::{ScriptDiagnosticProfile, SfcTypeDiagnostic};
use vize_l0::{Allocator, SourceBlock};
use vize_l1::embed::syntax::EmbedSyntax;

impl SourceSnapshot {
    /// Read editor script products and Canon's syntax diagnostics after native
    /// lowering. Editor reads reuse their exact original Program. Canon retains
    /// its own parser when its requested profile differs; in particular native
    /// TS Module and checker TS Unambiguous stay separate. A retained Program
    /// supplies a complete empty checker answer only if that exact requested
    /// profile is clean. Other profiles and holes keep their recovery behavior. No
    /// complete native File is required or admitted by this syntax-only read.
    #[inline]
    pub fn script_query_products_with_diagnostics_from(
        &self,
        state: &ServerState,
        owner: &NativeSfcObservation<'_>,
    ) -> Result<Option<(ScriptQueryProducts, Vec<SfcTypeDiagnostic>)>, ScriptQueryRefusal> {
        if !has_original_editor_program(owner) {
            // Recovery trees stay private, and native TS Module cannot serve
            // editor TS Unambiguous. When neither block can supply an editor
            // Program, use the exact existing combined reader for the file.
            // Preserve the native entry's source-identity/error precedence.
            if !core::ptr::eq(self.source(), owner.l1ir().source()) {
                self.check_current(&state.documents)
                    .map_err(ScriptQueryRefusal::Host)?;
                return Err(ScriptQueryRefusal::DescriptorSourceMismatch);
            }
            return self.script_query_products_with_diagnostics(state);
        }
        let mut diagnostics = Vec::new();
        let editor = self.with_native_script_blocks(state, owner, |out, root, name, block| {
            if block.content.is_empty() {
                // An empty block has no syntax diagnostics in any grammar.
                // Keep the original validated empty reader without preparing
                // a checker/editor profile or consulting a retained Program.
                return out.read_script(root, name, block, None, |_| Ok(()));
            }
            let checker = ScriptDiagnosticProfile::for_language(block.lang.as_deref());
            let editor = ScriptQueryProducts::script_type(block.lang.as_deref());
            if editor.is_unambiguous() || editor.is_jsx() {
                // Native script Programs use explicit non-JSX Module grammar.
                // A different editor grammar cannot reuse one; preserve the
                // existing combined reader without probing retained Programs.
                let grammar = (!block.content.is_empty()).then_some(checker.source_type());
                return out.read_script(root, name, block, grammar, |syntax| {
                    diagnostics.extend(
                        checker
                            .diagnostics(syntax)
                            .map_err(ScriptQueryRefusal::Checker)?,
                    );
                    Ok(())
                });
            }
            let (frame, prefix) = script_frame(root, block)?;
            if !out.read_retained_script(frame, prefix, name, block, owner) {
                // Preserve the existing shared-grammar schedule when native
                // syntax is unavailable: the editor and checker still parse once.
                return out.read_script_frame(
                    name,
                    block,
                    frame,
                    prefix,
                    Some(checker.source_type()),
                    |syntax| {
                        diagnostics.extend(
                            checker
                                .diagnostics(syntax)
                                .map_err(ScriptQueryRefusal::Checker)?,
                        );
                        Ok(())
                    },
                );
            }
            if frame.source().is_empty()
                || matching_script(owner, block)
                    .is_some_and(|syntax| clean_checker_program(syntax, frame, checker))
            {
                return Ok(());
            }
            let arena = Allocator::default();
            let syntax = AuthoredProgram::parse(&arena, frame, checker.source_type());
            diagnostics.extend(
                checker
                    .diagnostics(&syntax)
                    .map_err(ScriptQueryRefusal::Checker)?,
            );
            Ok(())
        })?;
        Ok(editor.map(|products| (products, diagnostics)))
    }
}

fn has_original_editor_program(owner: &NativeSfcObservation<'_>) -> bool {
    owner.scripts().iter().any(|script| {
        script.syntax().is_some_and(|syntax| {
            syntax.source_type() == SourceType::mjs() && syntax.program().is_some()
        })
    })
}

fn clean_checker_program(
    syntax: &EmbedSyntax<'_>,
    block: SourceBlock<'_>,
    checker: ScriptDiagnosticProfile,
) -> bool {
    syntax.source_type() == checker.source_type()
        && core::ptr::eq(syntax.source().text(), block.source())
        && syntax.program().is_some()
        && syntax.diagnostics().next().is_none()
}

#[cfg(test)]
mod tests;
