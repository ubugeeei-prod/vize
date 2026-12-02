//! Readonly current-IR debug checking, separate from frozen raw transport.

use super::VerifyObserver;
use crate::artifact::L2TemplateParts;
use vize_l0::pass::PassEvent;

impl VerifyObserver {
    /// Validate actual current nodes, retained host roles, scopes and facts.
    ///
    /// This borrows the tree without moving or sealing it. It cannot read an
    /// opaque generic provenance sink, and grants no original-source, native
    /// admission or cooked-text authority. The raw [`Self::check`] contract is
    /// unchanged; side-table page counts remain [`Self::check_table`]'s input.
    ///
    /// # Panics
    /// In debug builds the first typed structural failure names the pass.
    /// In release builds this body is empty, like the existing checks.
    pub fn check_current<P>(&self, event: &PassEvent<'_>, parts: &L2TemplateParts<'_, P>) {
        #[cfg(debug_assertions)]
        if let Err(error) = crate::artifact::validate_current_structure(parts) {
            fail(event, error);
        }
        #[cfg(not(debug_assertions))]
        let _ = (event, parts);
    }
}

#[cfg(debug_assertions)]
#[expect(
    clippy::panic,
    reason = "debug-only verifier aborts a broken compiler pass with its typed invariant failure"
)]
fn fail(event: &PassEvent<'_>, error: crate::artifact::L2TemplateError) {
    panic!(
        "L2 current verifier: structural failure after `{}.{}`\n{error:?}",
        event.pipeline.stage,
        event.desc().name,
    );
}
