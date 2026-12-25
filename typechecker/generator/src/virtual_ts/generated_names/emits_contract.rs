//! Whether the SFC's own `Emits` binding is its emit contract.
//!
//! vue-tsc reads a component's events from its macros. Whatever the SFC
//! declares, imports or re-exports as `Emits` is only a name: it stands in
//! for the contract while `defineEmits<Emits>()` names exactly that
//! module-level type and no model adds an `update:` event. Any other binding
//! of the name keeps its meaning, and the contract is declared beside it.

use vize_semantic::Croquis;

use crate::virtual_ts::generator::setup_scope::define_emits_type_requires_setup_scope;
use crate::virtual_ts::helpers::hygiene::authored_binding;

/// The module-local contract name beside an authored `Emits` binding.
pub(super) const RESOLVED_EMITS: &str = "$ResolvedEmits";

/// How the SFC's own module binds the public name `Emits`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) enum ModuleEmits {
    /// Nothing binds the name: the generator exports the contract under it.
    #[default]
    Unbound,
    /// The authored binding is the contract, with no generated alias.
    Contract,
    /// The authored binding is something else.
    Shadowed,
}

pub(super) fn module_emits(summary: &Croquis) -> ModuleEmits {
    let reexported = summary
        .re_export_forwards
        .iter()
        .any(|forward| forward.exported.as_str() == "Emits");
    if !reexported && !authored_binding(summary, "Emits") {
        return ModuleEmits::Unbound;
    }
    let names_binding = summary
        .macros
        .define_emits()
        .and_then(|call| call.type_args.as_deref())
        .and_then(|type_args| type_args.trim().strip_prefix('<')?.strip_suffix('>'))
        .is_some_and(|inner| inner.trim() == "Emits");
    if names_binding
        && summary.macros.models().is_empty()
        && !define_emits_type_requires_setup_scope(summary)
    {
        ModuleEmits::Contract
    } else {
        ModuleEmits::Shadowed
    }
}
