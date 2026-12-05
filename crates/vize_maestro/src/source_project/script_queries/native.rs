//! Original compiler-owned script Programs can serve the editor on the same source.
use super::{ScriptQueryProducts, ScriptQueryRefusal, ServerState, SourceSnapshot, script_frame};
use vize_atelier_sfc::SfcScriptBlock;
use vize_l0::{Allocator, SourceBlock, SourceRoot};
use vize_l1::embed::authored_program::AuthoredProgram;
use vize_l1::{container::vue::ScriptRole, embed::syntax::EmbedSyntax};
use vize_l1_to_l2::native_file::NativeSfcObservation;

impl SourceSnapshot {
    /// Collect the ordinary outline and file-rename candidates after native SFC lowering.
    /// A broken sibling can retain its own editor recovery behavior while another
    /// block supplies its actual Program. The observation must borrow this snapshot.
    pub fn script_query_products_from(
        &self,
        state: &ServerState,
        owner: &NativeSfcObservation<'_>,
    ) -> Result<Option<ScriptQueryProducts>, ScriptQueryRefusal> {
        self.with_native_script_blocks(state, owner, |out, root, name, block| {
            let (frame, prefix) = script_frame(root, block)?;
            if out.read_retained_script(frame, prefix, name, block, owner) {
                return Ok(());
            }
            let symbol = {
                let arena = Allocator::default();
                let syntax = AuthoredProgram::parse(
                    &arena,
                    frame,
                    ScriptQueryProducts::script_type(block.lang.as_deref()),
                );
                let symbol = ScriptQueryProducts::script_symbol(name, block, prefix, &syntax);
                out.read_authored_specifiers(&syntax);
                symbol
            };
            out.push_script_symbol(symbol);
            Ok(())
        })
    }

    fn with_native_script_blocks(
        &self,
        state: &ServerState,
        owner: &NativeSfcObservation<'_>,
        read: impl FnMut(
            &mut ScriptQueryProducts,
            SourceRoot<'_>,
            &'static str,
            &SfcScriptBlock<'_>,
        ) -> Result<(), ScriptQueryRefusal>,
    ) -> Result<Option<ScriptQueryProducts>, ScriptQueryRefusal> {
        // Keep the descriptor lookup's return small. Empty products are still
        // formed under the original guard, without making every nonempty read
        // return an enum large enough to carry the complete query products.
        let mut empty = None;
        let descriptor = self
            .with_current(&state.documents, |_| {
                // Authenticate the owner under the existing revision guard, before
                // the original language check. Foreign owners keep Host-before-
                // Mismatch priority without a separate current-document probe.
                if !core::ptr::eq(self.source(), owner.l1ir().source()) {
                    return Err(ScriptQueryRefusal::DescriptorSourceMismatch);
                }
                if self.language_id() != "vue" || crate::utils::is_jsx_path(self.uri().path()) {
                    return Err(ScriptQueryRefusal::Language);
                }
                let parsed = state.sfc_descriptor(self.uri(), self.source());
                let Some(descriptor) = parsed else {
                    return Ok(None);
                };
                if descriptor
                    .script
                    .as_ref()
                    .is_none_or(|block| block.content.is_empty())
                    && descriptor
                        .script_setup
                        .as_ref()
                        .is_none_or(|block| block.content.is_empty())
                {
                    // With no script content the complete answer needs no parsing.
                    // Form it under this revision's existing read guard, including
                    // every original frame/geometry check and block symbol. This
                    // avoids releasing and reacquiring the guard for a final check.
                    // Keep this pure empty reader separate from the nonempty
                    // callback so that callback is not captured by the guard.
                    empty = self.read_descriptor_blocks(
                        Some(&descriptor),
                        |out, root, name, block| {
                            let (_, prefix) = script_frame(root, block)?;
                            out.push_script_symbol(ScriptQueryProducts::retained_empty_symbol(
                                name, block, prefix,
                            ));
                            Ok(())
                        },
                    )?;
                    return Ok(None);
                }
                Ok(Some(descriptor))
            })
            .map_err(ScriptQueryRefusal::Host)??;
        let Some(descriptor) = descriptor else {
            return Ok(empty);
        };
        let result = self.read_descriptor_blocks(Some(&descriptor), read)?;
        self.check_current(&state.documents)
            .map_err(ScriptQueryRefusal::Host)?;
        Ok(result)
    }
}

impl ScriptQueryProducts {
    fn read_retained_script(
        &mut self,
        frame: SourceBlock<'_>,
        prefix: &str,
        name: &'static str,
        block: &SfcScriptBlock<'_>,
        owner: &NativeSfcObservation<'_>,
    ) -> bool {
        if frame.source().is_empty() {
            self.push_script_symbol(Self::retained_empty_symbol(name, block, prefix));
            return true;
        }
        if let Some(syntax) = matching_script(owner, block)
            && let Some(program) = syntax.program()
            && core::ptr::eq(frame.source(), syntax.source().text())
        {
            let outline = syntax.diagnostics().next().is_none().then_some(program);
            self.push_script_symbol(Self::symbol_from_program(name, block, prefix, outline));
            let visit_nested =
                outline.is_none() || Self::has_specifier_argument_list(frame.source().as_bytes());
            self.read_retained_specifiers(program, frame.start(), visit_nested);
            return true;
        }
        false
    }
}

fn matching_script<'o, 'a>(
    owner: &'o NativeSfcObservation<'a>,
    block: &SfcScriptBlock<'_>,
) -> Option<&'o EmbedSyntax<'a>> {
    let role = if block.setup {
        ScriptRole::Setup
    } else {
        ScriptRole::Ordinary
    };
    let observed = owner
        .scripts()
        .iter()
        .find(|script| script.role() == role)?;
    let span = observed.block().span();
    let syntax = observed.syntax()?;
    (span.start as usize == block.loc.start
        && span.end as usize == block.loc.end
        && syntax.source_type() == ScriptQueryProducts::script_type(block.lang.as_deref()))
    .then_some(syntax)
}

#[cfg(test)]
mod tests;

#[cfg(feature = "experimental-checker-script-queries")]
mod checker;
