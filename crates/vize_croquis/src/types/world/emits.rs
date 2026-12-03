//! Source-compatible public string query, delegated to the owning grammar frontend.
use super::ResolvedTypeWorld;
pub use vize_l2::analysis::type_contracts::ScopedTypeEvents;
impl ResolvedTypeWorld {
    pub fn resolve_events(&self, type_expression: &str) -> ScopedTypeEvents {
        vize_l1_to_l2::script_type_compatibility::resolve_events(
            self,
            &self.root_module,
            type_expression,
        )
    }
}
