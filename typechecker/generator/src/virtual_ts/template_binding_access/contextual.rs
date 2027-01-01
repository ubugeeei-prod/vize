use super::{Cow, TemplateBindingAccess};

impl TemplateBindingAccess<'_> {
    pub(crate) fn is_top_level_handler(&self) -> bool {
        let Some(summary) = self.summary else {
            return false;
        };
        summary
            .scopes
            .get_scope(self.scope_id)
            .filter(|scope| scope.kind == vize_semantic::ScopeKind::EventHandler)
            .and_then(|scope| summary.scopes.get_scope(scope.parent()?))
            .is_some_and(|parent| parent.kind == vize_semantic::ScopeKind::ScriptSetup)
    }

    /// Contextual keywords are valid JS identifiers: their value references
    /// belong to the semantic owner, including authored function scopes.
    pub(crate) fn contextual_reserved_bindings(&self) -> TemplateBindingAccess<'_> {
        TemplateBindingAccess {
            summary: self.summary,
            setup_ref_captures: self.setup_ref_captures,
            written_plain_unions: self.written_plain_unions,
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

/// Scope-aware view for the legacy hard-keyword normalizer. Contextual
/// keywords are deliberately left to the semantic AST pass.
impl TemplateBindingAccess<'_> {
    pub(crate) fn unshadowed_reserved_bindings(
        &self,
        scopes: &vize_semantic::ScopeChain,
    ) -> TemplateBindingAccess<'_> {
        let mut view = self.for_scope(self.scope_id);
        view.names.to_mut().retain(|name, _| {
            let mut current = Some(self.scope_id);
            while let Some(id) = current {
                let Some(scope) = scopes.get_scope(id) else {
                    break;
                };
                if matches!(
                    scope.kind,
                    vize_semantic::ScopeKind::VFor
                        | vize_semantic::ScopeKind::VSlot
                        | vize_semantic::ScopeKind::EventHandler
                        | vize_semantic::ScopeKind::VWhen
                ) && scope.has_binding(name.as_str())
                {
                    return false;
                }
                current = scope.parent();
            }
            true
        });
        // This view provides only reserved prop names, not inherited callees
        // or public dollar globals. Those are materialized after normalization.
        view.instance = None;
        view
    }
}
