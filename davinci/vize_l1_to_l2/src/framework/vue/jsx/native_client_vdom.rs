//! Additive control-flow policy for an owning Native client-VDOM frontend.
//!
//! The caller selects this policy from its actual output configuration. It is
//! not a source, provenance or native-completeness certificate. Public neutral
//! lowering retains its historical structural callback policy.
//!
//! Original Scoping/IDs prove named-self and explicit-binding independence.
//! Without them a named callback is conservatively retained as a whole host;
//! spelling alone never proves a symbol relationship. Host TypeScript still
//! follows the prior structural path until actual type erasure is available.

use super::{
    JsxComponent, JsxDialect, JsxL2Ir, JsxRefusal, JsxRoot, JsxSyntaxFacts,
    lower_component_with_policy, syntax,
};
use vize_l0::Allocator;
use vize_l2::component::ComponentDef;

/// Preserve a classic map callback when extracting it would lose its owner.
pub fn lower_component<'a>(
    allocator: &'a Allocator,
    file: &JsxL2Ir<'a, '_>,
    dialect: &JsxDialect,
    component: JsxComponent<'a>,
    root: JsxRoot<'_, '_>,
) -> Result<ComponentDef<'a>, JsxRefusal> {
    lower_component_with_policy(
        allocator,
        file,
        dialect,
        component,
        root,
        syntax::NoSyntax,
        true,
    )
}

/// The same target-selected policy with original exact-object syntax facts.
pub fn lower_component_with_syntax<'a>(
    allocator: &'a Allocator,
    file: &JsxL2Ir<'a, '_>,
    dialect: &JsxDialect,
    component: JsxComponent<'a>,
    root: JsxRoot<'_, '_>,
) -> Result<(ComponentDef<'a>, JsxSyntaxFacts<'a>), JsxRefusal> {
    let mut facts = JsxSyntaxFacts::new(file.source);
    let component =
        lower_component_with_policy(allocator, file, dialect, component, root, &mut facts, true)?;
    Ok((component, facts))
}
