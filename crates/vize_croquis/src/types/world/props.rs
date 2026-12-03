//! Source-compatible public string query, delegated to the owning grammar frontend.
use super::ResolvedTypeWorld;
pub use vize_l2::analysis::type_contracts::{ScopedTypeProperties, ScopedTypeProperty};
impl ResolvedTypeWorld {
    pub fn resolve_properties(&self, type_args: &str) -> ScopedTypeProperties {
        vize_l1_to_l2::script_type_compatibility::resolve_properties(
            self,
            &self.root_module,
            type_args,
        )
    }
}
