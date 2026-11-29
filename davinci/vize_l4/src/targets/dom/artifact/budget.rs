//! Vue-aware emission orchestration with the existing module identity.
//!
//! Physical policy ownership lives under `dialect/vue`; child declarations
//! remain here so every existing private and public path stays unchanged.

include!("../../../framework/vue/dom/budget.rs");

mod capture;
mod preflight;
mod recorded;
mod slot_scope;
