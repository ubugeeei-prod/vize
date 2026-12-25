//! Component tags that resolve to a script binding
//! (`CodegenContext::resolve_component_binding` /
//! `push_component_binding_tag`, non-inline): the tag, its camelized and
//! PascalCased spellings, with a prop kept only as a fallback (a renamed
//! props destructure never resolves), and a dotted `Foo.Bar` suffix
//! carried through.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_shared_lib::{String, camelize, capitalize};

use super::super::EmitCx;
use super::super::helper::Helper;
use super::super::options::{BindingKind, BindingTable};

pub(in crate::targets::dom::artifact) struct ComponentBinding<'a> {
    pub(in crate::targets::dom::artifact) name: String,
    pub(in crate::targets::dom::artifact) kind: BindingKind,
    pub(in crate::targets::dom::artifact) suffix: Option<&'a str>,
}

/// The binding a component tag resolves to, if the table names one.
pub(in crate::targets::dom::artifact) fn resolve<'a>(
    table: &BindingTable,
    component: &'a str,
) -> Option<ComponentBinding<'a>> {
    let (base, suffix) = match component.split_once('.') {
        Some((base, suffix)) => (base, Some(suffix)),
        None => (component, None),
    };
    let (mut name, mut kind) = resolve_base(table, base)?;
    if kind == BindingKind::PropsAliased {
        (name, kind) = first_prop_spelling(table, base)?;
    }
    Some(ComponentBinding { name, kind, suffix })
}

/// Whether the emit resolves `component` through the binding table.
pub(in crate::targets::dom::artifact) fn resolves<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    component: &str,
) -> bool {
    cx.scope
        .bindings()
        .is_some_and(|table| resolve(table, component).is_some())
}

/// Push the `$setup["Name"]` (`.suffix`) tag; `false` when the tag is not a
/// binding and the caller falls back to the resolved asset.
pub(in crate::targets::dom::artifact) fn push_tag<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    component: &str,
) -> bool {
    let Some(binding) = cx
        .scope
        .bindings()
        .and_then(|table| resolve(table, component))
    else {
        return false;
    };
    // `push_component_binding_tag`: an inlined render function reads the
    // binding straight from the closure, through `_unref` when the script
    // may have rebound it.
    let inline = cx.scope.inline();
    if binding.kind == BindingKind::Props {
        push_prop_tag(cx, &binding, inline);
        return true;
    }
    let needs_unref = inline
        && matches!(
            binding.kind,
            BindingKind::SetupLet | BindingKind::SetupMaybeRef | BindingKind::SetupRef
        );
    if needs_unref {
        cx.buf.use_helper(Helper::Unref);
        cx.buf.push(Helper::Unref.alias());
        cx.buf.push("(");
    }
    // Non-inline setup components are bracket reads (`$setup["MyButton"]`).
    // Expression identifiers stay `$setup.msg`. A dotted tag keeps the
    // suffix outside the brackets (`$setup["Ns"].Item`).
    if inline {
        cx.buf.push(binding.name.as_str());
    } else {
        cx.buf.push("$setup[\"");
        cx.buf
            .push(super::super::js::escape_js_string(binding.name.as_str()).as_str());
        cx.buf.push("\"]");
    }
    if needs_unref {
        cx.buf.push(")");
    }
    if let Some(suffix) = binding.suffix {
        cx.buf.push(".");
        cx.buf.push(suffix);
    }
    true
}

/// [`push_tag`]; in a composed map the binding read is anchored at its tag:
/// a resolved asset is anchored where it resolves, a binding is read in
/// place.
#[inline(always)]
pub(in crate::targets::dom::artifact) fn push_tag_anchored<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    component: &str,
) -> bool {
    if L::RECORDING {
        push_tag_recorded(cx, component)
    } else {
        push_tag(cx, component)
    }
}

#[cold]
#[inline(never)]
fn push_tag_recorded<L: DomLinks>(cx: &mut EmitCx<'_, L>, component: &str) -> bool {
    let mark = cx.buf.code.len();
    if !push_tag(cx, component) {
        return false;
    }
    cx.anchor_composed_at(mark, component);
    true
}

/// A prop used as a tag reads the props object (`__props` inline, `$props`
/// otherwise) through `_unref`, as Vue does. Out of line: an ordinary tag
/// never takes this path.
#[cold]
#[inline(never)]
fn push_prop_tag<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    binding: &ComponentBinding<'_>,
    inline: bool,
) {
    cx.buf.use_helper(Helper::Unref);
    cx.buf.push(Helper::Unref.alias());
    cx.buf
        .push(if inline { "(__props[\"" } else { "($props[\"" });
    cx.buf
        .push(super::super::js::escape_js_string(binding.name.as_str()).as_str());
    cx.buf.push("\"])");
    if let Some(suffix) = binding.suffix {
        cx.buf.push(".");
        cx.buf.push(suffix);
    }
}

/// A renamed props destructure (`{ icon: Icon }`) is not a setup reference
/// (Vue's `resolveSetupReference`): only a plain prop under another spelling
/// resolves, otherwise the tag is an asset. Out of line: reached only when
/// the first props spelling of a tag is a renamed destructure.
#[cold]
#[inline(never)]
fn first_prop_spelling(table: &BindingTable, name: &str) -> Option<(String, BindingKind)> {
    let camel = camelize(name);
    let pascal = capitalize(&camel);
    [name, camel.as_str(), pascal.as_str()]
        .into_iter()
        .find(|spelling| table.kind(spelling) == Some(BindingKind::Props))
        .map(|spelling| (String::from(spelling), BindingKind::Props))
}

fn resolve_base(table: &BindingTable, name: &str) -> Option<(String, BindingKind)> {
    let mut prop_fallback = None;
    if let Some(binding) = candidate(table, String::from(name), &mut prop_fallback) {
        return Some(binding);
    }
    let camel = camelize(name);
    if camel.as_str() != name
        && let Some(binding) = candidate(table, camel.clone(), &mut prop_fallback)
    {
        return Some(binding);
    }
    let pascal = capitalize(&camel);
    if pascal.as_str() != name
        && pascal.as_str() != camel.as_str()
        && let Some(binding) = candidate(table, pascal, &mut prop_fallback)
    {
        return Some(binding);
    }
    prop_fallback
}

fn candidate(
    table: &BindingTable,
    candidate: String,
    prop_fallback: &mut Option<(String, BindingKind)>,
) -> Option<(String, BindingKind)> {
    let kind = table.kind(candidate.as_str())?;
    if kind.is_props() {
        if prop_fallback.is_none() {
            *prop_fallback = Some((candidate, kind));
        }
        return None;
    }
    Some((candidate, kind))
}

#[cfg(test)]
mod tests {
    use super::resolve;
    use crate::targets::dom::artifact::options::{BindingKind, BindingTable};

    #[test]
    fn tags_resolve_exact_camel_pascal_with_props_fallback() {
        let table = BindingTable::new(
            [
                ("MyComp", BindingKind::SetupConst),
                ("fooBar", BindingKind::ExternalModule),
                ("Icon", BindingKind::Props),
                ("Ns", BindingKind::SetupConst),
            ],
            [],
            true,
        );
        assert_eq!(resolve(&table, "MyComp").unwrap().name.as_str(), "MyComp");
        assert_eq!(resolve(&table, "my-comp").unwrap().name.as_str(), "MyComp");
        assert_eq!(resolve(&table, "foo-bar").unwrap().name.as_str(), "fooBar");
        let icon = resolve(&table, "icon").unwrap();
        assert_eq!(icon.name.as_str(), "Icon");
        assert_eq!(icon.kind, BindingKind::Props);
        let dotted = resolve(&table, "Ns.Item").unwrap();
        assert_eq!(dotted.name.as_str(), "Ns");
        assert_eq!(dotted.suffix, Some("Item"));
        assert!(resolve(&table, "other").is_none());
    }
}
