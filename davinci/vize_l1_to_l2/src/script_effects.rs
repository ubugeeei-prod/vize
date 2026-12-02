//! Script effect syntax lowering into the neutral L2 dependency graph.
//!
//! The declaration observer and call collection share one original Program
//! head walk. Calls retain their source syntax until the role's hoisted
//! declarations and Vue imports have settled, then each selected argument is
//! read once with that role's reactive names. No source is reparsed here.
pub mod reads;

#[cfg(feature = "script-effect-queries")]
mod original;
#[cfg(feature = "script-effect-queries")]
pub use original::{ScriptEffectError, ScriptEffectInput, visit_sfc_effect_facts};

#[cfg(all(test, feature = "script-effect-queries"))]
mod tests;
