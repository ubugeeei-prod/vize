//! Semantic analysis helpers and element traversal methods.
//!
//! Provides convenience methods on `LintContext` for accessing semantic
//! analysis data from croquis, managing element scope, and reporting
//! diagnostics with various severity and help levels.

use crate::diagnostic::LintDiagnostic;
use crate::ir::ByteRange;
use memchr::memchr_iter;
use vize_l0::CompactString;
use vize_relief::{BindingType, SourceLocation};

use super::{LintContext, state::ElementContext};

impl<'a> LintContext<'a> {
    /// Compute line offsets for fast line number lookup.
    ///
    /// Diagnostics ask for byte-offset-to-line conversion repeatedly during one
    /// lint pass. Building this table once with `memchr` turns those lookups
    /// into binary searches instead of rescanning the source for every report.
    fn compute_line_offsets(source: &str) -> Vec<u32> {
        let mut offsets = vec![0];
        for offset in memchr_iter(b'\n', source.as_bytes()) {
            offsets.push((offset + 1) as u32);
        }
        offsets
    }

    /// Get line number (1-indexed) from byte offset.
    #[inline]
    pub fn offset_to_line(&self, offset: u32) -> u32 {
        let line_offsets = self
            .line_offsets
            .get_or_init(|| Self::compute_line_offsets(self.source));
        match line_offsets.binary_search(&offset) {
            Ok(line) => (line + 1) as u32,
            Err(line) => line as u32,
        }
    }

    /// Report an error at a location.
    #[inline]
    pub fn error(&mut self, message: impl Into<CompactString>, loc: &SourceLocation) {
        self.report(LintDiagnostic::error(
            self.current_rule,
            message,
            loc.span.start,
            loc.span.end,
        ));
    }

    /// Report an error at a [`ByteRange`].
    ///
    /// Markup-IR rules carry source positions as backend-neutral
    /// [`ByteRange`]s (projected from either a `vize_relief`
    /// [`SourceLocation`] or an OXC span), so this is the range-based twin of
    /// [`Self::error`]. The range already addresses the *original* source, so
    /// diagnostics and fixes map back to the syntax the user wrote.
    #[inline]
    pub fn error_at(&mut self, message: impl Into<CompactString>, range: ByteRange) {
        self.report(LintDiagnostic::error(
            self.current_rule,
            message,
            range.start,
            range.end,
        ));
    }

    /// Report a warning at a [`ByteRange`]. See [`Self::error_at`].
    #[inline]
    pub fn warn_at(&mut self, message: impl Into<CompactString>, range: ByteRange) {
        self.report(LintDiagnostic::warn(
            self.current_rule,
            message,
            range.start,
            range.end,
        ));
    }

    /// Report an error at a [`ByteRange`] with a help message.
    #[inline]
    pub fn error_at_with_help(
        &mut self,
        message: impl Into<CompactString>,
        range: ByteRange,
        help: impl Into<CompactString>,
    ) {
        let mut diag = LintDiagnostic::error(self.current_rule, message, range.start, range.end);
        let help_str: CompactString = help.into();
        if let Some(processed) = self.help_level.process(help_str.as_str()) {
            diag = diag.with_help(processed);
        }
        self.report(diag);
    }

    /// Report a warning at a [`ByteRange`] with a help message.
    #[inline]
    pub fn warn_at_with_help(
        &mut self,
        message: impl Into<CompactString>,
        range: ByteRange,
        help: impl Into<CompactString>,
    ) {
        let mut diag = LintDiagnostic::warn(self.current_rule, message, range.start, range.end);
        let help_str: CompactString = help.into();
        if let Some(processed) = self.help_level.process(help_str.as_str()) {
            diag = diag.with_help(processed);
        }
        self.report(diag);
    }

    /// Report a warning at a location.
    #[inline]
    pub fn warn(&mut self, message: impl Into<CompactString>, loc: &SourceLocation) {
        self.report(LintDiagnostic::warn(
            self.current_rule,
            message,
            loc.span.start,
            loc.span.end,
        ));
    }

    /// Report an error with help message.
    #[inline]
    pub fn error_with_help(
        &mut self,
        message: impl Into<CompactString>,
        loc: &SourceLocation,
        help: impl Into<CompactString>,
    ) {
        let mut diag =
            LintDiagnostic::error(self.current_rule, message, loc.span.start, loc.span.end);
        let help_str: CompactString = help.into();
        if let Some(processed) = self.help_level.process(help_str.as_str()) {
            diag = diag.with_help(processed);
        }
        self.report(diag);
    }

    /// Report a warning with help message.
    #[inline]
    pub fn warn_with_help(
        &mut self,
        message: impl Into<CompactString>,
        loc: &SourceLocation,
        help: impl Into<CompactString>,
    ) {
        let mut diag =
            LintDiagnostic::warn(self.current_rule, message, loc.span.start, loc.span.end);
        let help_str: CompactString = help.into();
        if let Some(processed) = self.help_level.process(help_str.as_str()) {
            diag = diag.with_help(processed);
        }
        self.report(diag);
    }

    /// Report a diagnostic with related label.
    #[inline]
    pub fn error_with_label(
        &mut self,
        message: impl Into<CompactString>,
        loc: &SourceLocation,
        label_message: impl Into<CompactString>,
        label_loc: &SourceLocation,
    ) {
        self.report(
            LintDiagnostic::error(self.current_rule, message, loc.span.start, loc.span.end)
                .with_label(label_message, label_loc.span.start, label_loc.span.end),
        );
    }

    /// Get collected diagnostics.
    #[inline]
    pub fn into_diagnostics(self) -> Vec<LintDiagnostic> {
        match self.callback_order {
            Some(order) => order.finish(self.diagnostics),
            None => self.diagnostics,
        }
    }

    /// Retain explicit origin until the engine's final suppression pass.
    pub(crate) fn into_entries(self) -> crate::diagnostic::DiagnosticBatch {
        let mut entries = crate::diagnostic::DiagnosticBatch::from_emissions(
            self.diagnostics,
            &self.operational_emissions,
        );
        if let Some(order) = self.callback_order {
            order.finish_entries(&mut entries);
        }
        entries
    }

    /// Get reference to collected diagnostics.
    #[inline]
    pub fn diagnostics(&self) -> &[LintDiagnostic] {
        &self.diagnostics
    }

    // =========================================================================
    // Element stack management
    // =========================================================================

    /// Push an element onto the context stack.
    #[inline]
    pub fn push_element(&mut self, ctx: ElementContext) {
        // Add v-for vars to scope
        for var in &ctx.v_for_vars {
            *self.scope_variables.entry(var.clone()).or_default() += 1;
        }
        self.element_stack.push(ctx);
    }

    /// Pop an element from the context stack.
    #[inline]
    pub fn pop_element(&mut self) -> Option<ElementContext> {
        if let Some(ctx) = self.element_stack.pop() {
            // Remove v-for vars from scope
            for var in &ctx.v_for_vars {
                let remove = self.scope_variables.get_mut(var).is_some_and(|count| {
                    *count -= 1;
                    *count == 0
                });
                if remove {
                    self.scope_variables.remove(var);
                }
            }
            Some(ctx)
        } else {
            None
        }
    }

    /// Check if inside a v-for loop.
    #[inline]
    pub fn is_in_v_for(&self) -> bool {
        self.element_stack.iter().any(|e| e.has_v_for)
    }

    /// Get all v-for variables in current scope.
    #[inline]
    pub fn v_for_vars(&self) -> impl Iterator<Item = &str> {
        self.element_stack
            .iter()
            .flat_map(|e| e.v_for_vars.iter().map(|s| s.as_str()))
    }

    /// Check if a variable is defined by a parent v-for.
    #[inline]
    pub fn is_v_for_var(&self, name: &str) -> bool {
        self.scope_variables.contains_key(name)
    }

    /// The innermost template scope that declares `name` for a directive on the
    /// current element: `"v-for"` or `"v-slot"` and the byte range of its value.
    ///
    /// An element's own `v-for` covers its directives; its own `v-slot` covers
    /// only its children.
    pub fn template_scope_of(&self, name: &str) -> Option<(&'static str, (u32, u32))> {
        if !self.is_v_for_var(name) {
            return None;
        }
        let current = self.element_stack.len().checked_sub(1)?;
        let declares = |names: &[CompactString]| names.iter().any(|declared| declared == name);
        self.element_stack
            .iter()
            .enumerate()
            .rev()
            .find_map(|(depth, element)| {
                let loop_count = element.v_for_scope.map_or(0, |(_, count)| count);
                let (loop_names, slot_names) = element.v_for_vars.split_at_checked(loop_count)?;
                if depth != current && declares(slot_names) {
                    return Some(("v-slot", element.v_slot_scope?));
                }
                let (range, _) = element.v_for_scope?;
                declares(loop_names).then_some(("v-for", range))
            })
    }

    /// Check if a variable is defined by a PARENT v-for (excluding current element).
    ///
    /// This is useful for shadow detection where we want to check if a variable
    /// in the current v-for shadows a variable from an outer scope.
    #[inline]
    pub fn is_parent_v_for_var(&self, name: &str) -> bool {
        // Check all elements except the last one (current element)
        if self.element_stack.len() < 2 {
            return false;
        }
        for elem in self.element_stack.iter().take(self.element_stack.len() - 1) {
            for var in &elem.v_for_vars {
                if var.as_str() == name {
                    return true;
                }
            }
        }
        false
    }

    /// Get current element context (top of stack).
    #[inline]
    pub fn current_element(&self) -> Option<&ElementContext> {
        self.element_stack.last()
    }

    /// Get parent element context.
    #[inline]
    pub fn parent_element(&self) -> Option<&ElementContext> {
        if self.element_stack.len() >= 2 {
            self.element_stack.get(self.element_stack.len() - 2)
        } else {
            None
        }
    }

    /// Check if any ancestor element matches the given predicate.
    ///
    /// Searches the element stack from bottom to top (excluding the current element).
    /// Useful for detecting nested interactive elements or content model violations.
    #[inline]
    pub fn has_ancestor(&self, predicate: impl Fn(&ElementContext) -> bool) -> bool {
        if self.element_stack.len() < 2 {
            return false;
        }
        self.element_stack
            .iter()
            .take(self.element_stack.len() - 1)
            .any(predicate)
    }

    /// Get the error count (cached, O(1)).
    #[inline]
    pub fn error_count(&self) -> usize {
        self.error_count
    }

    /// Get the warning count (cached, O(1)).
    #[inline]
    pub fn warning_count(&self) -> usize {
        self.warning_count
    }

    // =========================================================================
    // Semantic Analysis Helpers
    // =========================================================================
    // These methods leverage croquis Croquis when available.
    // They provide fallback behavior when analysis is not available.

    /// Check if a variable is defined (in any scope or script binding).
    ///
    /// Uses semantic analysis if available, otherwise falls back to
    /// v-for variable tracking only.
    #[inline]
    pub fn is_variable_defined(&self, name: &str) -> bool {
        // First check template-local scope (v-for variables)
        if self.is_v_for_var(name) {
            return true;
        }

        // Then check semantic analysis if available
        if let Some(analysis) = &self.analysis {
            return analysis.is_defined(name);
        }

        false
    }

    /// Get the binding type for a variable.
    ///
    /// Returns None if analysis is not available or variable is not found.
    #[inline]
    pub fn get_binding_type(&self, name: &str) -> Option<BindingType> {
        self.analysis.and_then(|a| a.get_binding_type(name))
    }

    /// Check if a name refers to a script-level binding.
    #[inline]
    pub fn has_script_binding(&self, name: &str) -> bool {
        self.analysis
            .map(|a| a.bindings.contains(name))
            .unwrap_or(false)
    }

    /// Check if a component is registered or imported.
    #[inline]
    pub fn is_component_registered(&self, name: &str) -> bool {
        self.analysis
            .map(|a| a.is_component_registered(name))
            .unwrap_or(false)
    }

    /// Check if a prop is defined via defineProps.
    #[inline]
    pub fn has_prop(&self, name: &str) -> bool {
        self.analysis
            .map(|a| a.macros.props().iter().any(|p| p.name.as_str() == name))
            .unwrap_or(false)
    }

    /// Check if an emit is defined via defineEmits.
    #[inline]
    pub fn has_emit(&self, name: &str) -> bool {
        self.analysis
            .map(|a| a.macros.emits().iter().any(|e| e.name.as_str() == name))
            .unwrap_or(false)
    }

    /// Check if a model is defined via defineModel.
    #[inline]
    pub fn has_model(&self, name: &str) -> bool {
        self.analysis
            .map(|a| a.macros.models().iter().any(|m| m.name.as_str() == name))
            .unwrap_or(false)
    }

    /// Check if the component uses async setup (top-level await).
    #[inline]
    pub fn is_async_setup(&self) -> bool {
        self.analysis.map(|a| a.is_async()).unwrap_or(false)
    }

    /// Get all props defined in the component.
    pub fn get_props(&self) -> Vec<&str> {
        self.analysis
            .map(|a| a.macros.props().iter().map(|p| p.name.as_str()).collect())
            .unwrap_or_default()
    }

    /// Get all emits defined in the component.
    pub fn get_emits(&self) -> Vec<&str> {
        self.analysis
            .map(|a| a.macros.emits().iter().map(|e| e.name.as_str()).collect())
            .unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::LintContext;
    use vize_l0::Allocator;

    #[test]
    fn line_offsets_stay_lazy_until_a_line_is_requested() {
        let allocator = Allocator::default();
        let context = LintContext::new(&allocator, "first\nsecond\nthird", "Lazy.vue");

        assert!(context.line_offsets.get().is_none());
        assert_eq!(context.offset_to_line(8), 2);
        assert_eq!(
            context.line_offsets.get().map(Vec::as_slice),
            Some(&[0, 6, 13][..])
        );
    }
}
