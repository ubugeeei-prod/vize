use super::{Cow, TemplateBindingAccess};

impl TemplateBindingAccess<'_> {
    /// Contextual keywords are valid JS identifiers: their value references
    /// belong to the semantic owner, including authored function scopes.
    pub(crate) fn contextual_reserved_bindings(&self) -> TemplateBindingAccess<'_> {
        TemplateBindingAccess {
            summary: self.summary,
            setup_ref_captures: self.setup_ref_captures,
            names: Cow::Owned(
                self.names
                    .iter()
                    .filter(|(name, _)| matches!(name.as_str(), "as" | "from" | "of"))
                    .map(|(name, receiver)| (name.clone(), *receiver))
                    .collect(),
            ),
            lexical: Cow::Borrowed(self.lexical.as_ref()),
            instance: None,
            diagnostic_prefixes: super::DiagnosticPrefixes::Borrowed(
                self.diagnostic_prefixes.get(),
            ),
            scope_id: self.scope_id,
        }
    }
}
