//! Compose native editor reads with Canon's original checking grammar.
use super::{
    AuthoredProgram, NativeSfcObservation, ScriptQueryProducts, ScriptQueryRefusal, ServerState,
    SourceSnapshot, matching_script, script_frame,
};
use oxc_span::SourceType;
use vize_canon::{ScriptDiagnosticProfile, SfcTypeDiagnostic};
use vize_l0::{Allocator, SourceBlock, SourceRoot};
use vize_l1::{container::vue::ScriptRole, embed::syntax::EmbedSyntax};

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
        if owner.scripts().iter().all(|script| {
            script
                .syntax()
                .is_none_or(|syntax| syntax.program().is_none())
        }) {
            // No role can supply an original Program. Select the original
            // per-block reader once instead of probing every block again.
            // Keep the native descriptor/empty completion and revision-guard
            // schedule even when the legacy descriptor rejects the source.
            let mut diagnostics = Vec::new();
            let editor =
                self.with_native_script_blocks(state, owner, |out, root, name, block| {
                    if block.content.is_empty() {
                        let (_, prefix) = script_frame(root, block)?;
                        out.push_script_symbol(ScriptQueryProducts::retained_empty_symbol(
                            name, block, prefix,
                        ));
                        return Ok(());
                    }
                    let checker = ScriptDiagnosticProfile::for_language(block.lang.as_deref());
                    let editor = ScriptQueryProducts::script_type(block.lang.as_deref());
                    if editor == checker.source_type() {
                        return out.read_shared_checker_script(
                            root,
                            name,
                            block,
                            editor,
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
                    out.read_distinct_checker_script(
                        root,
                        name,
                        block,
                        editor,
                        checker,
                        &mut diagnostics,
                    )
                })?;
            return Ok(editor.map(|products| (products, diagnostics)));
        }
        let mut diagnostics = Vec::new();
        let editor = self.with_native_script_blocks(state, owner, |out, root, name, block| {
            if block.content.is_empty() {
                // An empty block has no syntax diagnostics in any grammar.
                // Validate its original frame, then reuse native tag geometry
                // without constructing a whole-prefix line index or preparing
                // a checker/editor profile or retained Program query.
                let (_, prefix) = script_frame(root, block)?;
                out.push_script_symbol(ScriptQueryProducts::retained_empty_symbol(
                    name, block, prefix,
                ));
                return Ok(());
            }
            let checker = ScriptDiagnosticProfile::for_language(block.lang.as_deref());
            let editor = ScriptQueryProducts::script_type(block.lang.as_deref());
            if editor == checker.source_type() {
                // Parse this requested grammar once, as the existing reader
                // does. Native TS Module never substitutes for TS Unambiguous.
                return out.read_shared_checker_script(root, name, block, editor, |syntax| {
                    diagnostics.extend(
                        checker
                            .diagnostics(syntax)
                            .map_err(ScriptQueryRefusal::Checker)?,
                    );
                    Ok(())
                });
            }
            if editor.is_unambiguous()
                || editor.is_jsx()
                || !has_original_program_for_role(owner, block)
            {
                // Native script Programs use explicit non-JSX Module grammar.
                // A negative probe visits only this original role, avoiding
                // discovery across unrelated siblings. A positive answer is
                // still authenticated by read_retained_script's complete
                // role/span/profile/source checks below.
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

impl ScriptQueryProducts {
    /// Both original grammars are required. Keep read_script_frame's exact
    /// parse/reset/drop schedule while selecting this known schedule once.
    #[inline]
    fn read_distinct_checker_script(
        &mut self,
        root: SourceRoot<'_>,
        name: &'static str,
        block: &vize_atelier_sfc::SfcScriptBlock<'_>,
        editor: SourceType,
        checker: ScriptDiagnosticProfile,
        diagnostics: &mut Vec<SfcTypeDiagnostic>,
    ) -> Result<(), ScriptQueryRefusal> {
        debug_assert_ne!(editor, checker.source_type());
        let (frame, prefix) = script_frame(root, block)?;
        let symbol = {
            let mut arena = Allocator::default();
            let symbol = {
                let syntax = AuthoredProgram::parse(&arena, frame, editor);
                let symbol = Self::checker_script_symbol(name, block, prefix, &syntax);
                self.read_selected_specifiers(&syntax);
                symbol
            };
            let used = arena.allocated_bytes();
            arena.reset();
            if arena.as_oxc().capacity() < used {
                drop(arena);
                arena = Allocator::default();
            }
            let syntax = AuthoredProgram::parse(&arena, frame, checker.source_type());
            diagnostics.extend(
                checker
                    .diagnostics(&syntax)
                    .map_err(ScriptQueryRefusal::Checker)?,
            );
            symbol
        };
        self.push_script_symbol(symbol);
        Ok(())
    }

    /// The caller selected the exact same original editor/checker grammar.
    /// Keep the existing observers and arena lifetime without selecting the
    /// editor profile again or carrying an optional second-parser schedule.
    fn read_shared_checker_script(
        &mut self,
        root: SourceRoot<'_>,
        name: &'static str,
        block: &vize_atelier_sfc::SfcScriptBlock<'_>,
        profile: SourceType,
        mut observe: impl FnMut(&AuthoredProgram<'_>) -> Result<(), ScriptQueryRefusal>,
    ) -> Result<(), ScriptQueryRefusal> {
        let (frame, prefix) = script_frame(root, block)?;
        let symbol = {
            let arena = Allocator::default();
            let syntax = AuthoredProgram::parse(&arena, frame, profile);
            let symbol = Self::checker_script_symbol(name, block, prefix, &syntax);
            self.read_selected_specifiers(&syntax);
            observe(&syntax)?;
            symbol
        };
        self.push_script_symbol(symbol);
        Ok(())
    }
}

fn has_original_program_for_role(
    owner: &NativeSfcObservation<'_>,
    block: &vize_atelier_sfc::SfcScriptBlock<'_>,
) -> bool {
    let role = if block.setup {
        ScriptRole::Setup
    } else {
        ScriptRole::Ordinary
    };
    owner
        .scripts()
        .iter()
        .find(|script| script.role() == role)
        .and_then(|script| script.syntax())
        .is_some_and(|syntax| syntax.program().is_some())
}

#[cfg(test)]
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
