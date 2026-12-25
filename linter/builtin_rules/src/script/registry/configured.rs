//! Script rules that carry options of the project configuration.
//!
//! Each is boxed beside its type. Boxing it where the options are read would
//! compile the rule a second time in that crate.

use crate::script::{
    ConsistentTypeImports, CustomEventNameCasing, DefineMacrosOrder, DefinePropsDestructuring,
    EventNameCasing, NoBooleanDefault, NoRestrictedMembers, RestrictedGlobals,
};
use vize_linter_rule::script_rule::ScriptRule;
use vize_shared_lib::{
    String,
    config::{
        BooleanDefaultPolicy, ConsistentTypeImportsOptions, DefineMacrosOrderOptions,
        PropsDestructureMode,
    },
};

/// `script/consistent-type-imports` with the project's options.
pub fn consistent_type_imports(options: &ConsistentTypeImportsOptions) -> Box<dyn ScriptRule> {
    Box::new(ConsistentTypeImports::from_options(options))
}

/// `script/custom-event-name-casing` with the project's casing.
pub fn custom_event_name_casing(casing: EventNameCasing) -> Box<dyn ScriptRule> {
    Box::new(CustomEventNameCasing::new(casing))
}

/// `script/define-macros-order` with the project's order.
pub fn define_macros_order(options: DefineMacrosOrderOptions) -> Box<dyn ScriptRule> {
    Box::new(DefineMacrosOrder::configured(options))
}

/// `script/define-props-destructuring` with the project's mode.
pub fn define_props_destructuring(mode: PropsDestructureMode) -> Box<dyn ScriptRule> {
    Box::new(DefinePropsDestructuring::configured(mode))
}

/// `script/no-boolean-default` with the project's policy.
pub fn no_boolean_default(policy: BooleanDefaultPolicy) -> Box<dyn ScriptRule> {
    Box::new(NoBooleanDefault::configured(policy))
}

/// `script/no-restricted-globals` with the project's deny list.
pub fn no_restricted_globals(globals: Vec<(String, Option<String>)>) -> Box<dyn ScriptRule> {
    Box::new(RestrictedGlobals::configured(globals))
}

/// `script/no-restricted-members` with the project's deny list.
pub fn no_restricted_members(
    members: Vec<(String, String, Option<String>)>,
) -> Box<dyn ScriptRule> {
    Box::new(NoRestrictedMembers::configured(members))
}
