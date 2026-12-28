//! Readonly setup capture ownership, before event write projection.
use super::TemplateBindingAccess;

impl TemplateBindingAccess<'_> {
    /// A newly captured readonly wrapper, not a same-named template local.
    pub(crate) fn readonly_write_capture(&self, name: &str) -> bool {
        use vize_semantic::{ScopeKind, reactivity::ReactiveKind};
        let Some(summary) = self.summary else {
            return false;
        };
        if !self
            .setup_ref_captures
            .iter()
            .any(|capture| capture == name)
            || summary.macros.props_object_local() == Some(name)
            || !summary.reactivity.lookup(name).is_some_and(|source| {
                matches!(
                    source.kind,
                    ReactiveKind::Readonly | ReactiveKind::ShallowReadonly
                )
            })
        {
            return false;
        }
        let mut current = Some(self.scope_id);
        while let Some(id) = current {
            let Some(scope) = summary.scopes.get_scope(id) else {
                return false;
            };
            if scope.has_binding(name) {
                return !matches!(
                    scope.kind,
                    ScopeKind::VFor
                        | ScopeKind::VSlot
                        | ScopeKind::EventHandler
                        | ScopeKind::Callback
                        | ScopeKind::Closure
                        | ScopeKind::Block
                );
            }
            current = scope.parent();
        }
        true
    }
}
