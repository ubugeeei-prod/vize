//! Props that only some members of a component union declare.
//!
//! A computed or conditional component (`wide ? Range : Single`) has a union
//! type. A member that does not declare a prop takes any value for it, so an
//! absent value is valid as well: `undefined` joins the declared type. A
//! value of a wrong type is still an error, and so is `undefined` for a prop
//! that every member declares.

use vize_carton::{String, cstr};
use vize_croquis::{Croquis, ScopeData, analysis::ComponentUsage};
use vize_relief::BindingType;

use crate::virtual_ts::script_facts;

/// Whether the component of `usage` can be a union: a dynamic target or a
/// script value that is not itself an import.
pub(super) fn may_be_union(summary: &Croquis, usage: &ComponentUsage, reference: &str) -> bool {
    if vize_croquis::drawer::is_dynamic_component_alias(usage.name.as_str()) {
        return true;
    }
    let root = reference
        .split_once('.')
        .map_or(reference, |(root, _)| root);
    match script_facts::binding_type(summary, root) {
        Some(BindingType::SetupRef | BindingType::SetupLet) => true,
        Some(BindingType::SetupMaybeRef) => !is_import(summary, root),
        _ => false,
    }
}

fn is_import(summary: &Croquis, name: &str) -> bool {
    summary.scopes.iter().any(|scope| {
        matches!(
            scope.data(),
            ScopeData::ExternalModule(module)
                if module.exports.iter().any(|export| export.local_name == name)
        )
    })
}

/// `resolved`, plus `undefined` when some members of `props` declare the prop
/// and others do not. Inferring the type first makes messages print it instead
/// of the generated alias.
pub(in crate::virtual_ts::scope) fn accept_undeclared(
    resolved: &str,
    props: &str,
    camel_name: &str,
    authored_name: &str,
) -> String {
    let keys = if camel_name == authored_name {
        cstr!("'{camel_name}'")
    } else {
        cstr!("('{camel_name}' | '{authored_name}')")
    };
    cstr!(
        "[{resolved}, {props} extends infer __P ? __P extends unknown ? [{keys} & keyof __P] extends [never] ? false : true : never : never] extends [infer __V, infer __D] ? __V | ([boolean] extends [__D] ? undefined : never) : never"
    )
}
