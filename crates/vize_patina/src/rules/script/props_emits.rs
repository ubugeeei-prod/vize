//! Props & emits validation script rules.
//!
//! Groups the rule and shared-helper modules that analyze Vue component
//! `defineProps`/`defineEmits` declarations and their Options API equivalents,
//! so the parent `script` module file does not grow per added rule.

mod compiler_macro_bindings;
mod consistent_key_quotes;
mod emits_source;
mod no_required_prop_with_default;
mod no_reserved_props;
mod no_unused_emit_declarations;
mod prefer_define_emits_binding;
mod prefer_prop_type_boolean_first;
mod props_source;
mod require_default_prop;
pub(crate) mod require_explicit_emits;
pub(crate) mod require_prop_types;
mod require_typed_object_prop;
pub(crate) mod require_valid_default_prop;
mod return_in_emits_validator;
mod template_emits;
pub(crate) mod type_prop_names;
pub(crate) mod typed_prop_defaults;

pub(crate) use props_source::collect_options_props;
pub(crate) use props_source::collect_runtime_props;

pub use consistent_key_quotes::ConsistentPropsEmitsKeyQuotes;
pub use no_required_prop_with_default::NoRequiredPropWithDefault;
pub use no_reserved_props::NoReservedProps;
pub use no_unused_emit_declarations::NoUnusedEmitDeclarations;
pub use prefer_define_emits_binding::PreferDefineEmitsBinding;
pub use prefer_prop_type_boolean_first::PreferPropTypeBooleanFirst;
pub use require_default_prop::RequireDefaultProp;
pub use require_explicit_emits::RequireExplicitEmits;
pub use require_prop_types::RequirePropTypes;
pub use require_typed_object_prop::RequireTypedObjectProp;
pub use require_valid_default_prop::RequireValidDefaultProp;
pub use return_in_emits_validator::{EmitsModuleScript, ReturnInEmitsValidator};

/// Reuse the existing conservative same-program macro binding proof.
pub(super) fn compiler_macro_is_shadowed(program: &oxc_ast::ast::Program<'_>, name: &str) -> bool {
    compiler_macro_bindings::shadowed(program, name)
}
