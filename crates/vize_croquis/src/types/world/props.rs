//! Source-compatible public string query, delegated to the owning grammar frontend.
use super::ResolvedTypeWorld;
use vize_carton::CompactString;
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

impl crate::types::TypeResolver {
    pub fn resolved_props_complete(&self) -> Option<bool> {
        self.resolved_props_complete
    }

    pub fn resolved_prop_module(&self, name: &str) -> Option<&str> {
        self.resolved_prop_modules
            .get(name)
            .map(CompactString::as_str)
    }

    pub fn record_resolved_properties(&mut self, properties: &ScopedTypeProperties) {
        self.resolved_props_complete = Some(properties.complete);
        self.resolved_prop_modules = properties
            .properties
            .iter()
            .map(|prop| (prop.name.clone(), prop.module.clone()))
            .collect();
    }
}
