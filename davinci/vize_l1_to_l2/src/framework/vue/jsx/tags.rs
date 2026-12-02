//! Component roles chosen from original names and semantic reference IDs.

use super::{Cx, JsxRefusal, syntax::SyntaxSink};
use oxc_ast::ast::JSXElementName;
use vize_l2::op::{
    Attribute, BindingOp, ComponentCallee, ComponentChildren, ComponentRuntimeValue,
};

#[derive(Clone, Copy)]
pub(super) enum Tag<'a> {
    Element(&'a str),
    Named(&'a str, ComponentChildren),
    Value(ComponentChildren),
    Runtime(ComponentRuntimeValue, ComponentChildren),
}

impl<'a> Tag<'a> {
    pub(super) const fn children(self) -> Option<ComponentChildren> {
        match self {
            Self::Element(_) => None,
            Self::Named(_, children) | Self::Value(children) | Self::Runtime(_, children) => {
                Some(children)
            }
        }
    }

    pub(super) fn callee(
        self,
        direct: Option<ComponentCallee<'a>>,
        attributes: &[Attribute<'_>],
        bindings: &[BindingOp<'_>],
    ) -> Result<ComponentCallee<'a>, JsxRefusal> {
        Ok(match self {
            Self::Value(_) => return direct.ok_or(JsxRefusal::Tag),
            Self::Runtime(value, policy) => ComponentCallee::RuntimeValue(value, policy),
            Self::Named(name, policy) => {
                super::super::callee::framework_selector(name, attributes, bindings).map_or_else(
                    || match policy {
                        ComponentChildren::Slots => ComponentCallee::ResolvedAssetSlots(name),
                        ComponentChildren::Array => ComponentCallee::ResolvedAssetArray(name),
                    },
                    ComponentCallee::FrameworkSelection,
                )
            }
            Self::Element(name) => {
                super::super::callee::framework_selector(name, attributes, bindings).map_or(
                    ComponentCallee::Asset(name),
                    ComponentCallee::FrameworkSelection,
                )
            }
        })
    }
}

pub(super) fn tag<'a>(
    cx: &Cx<'a, '_, impl SyntaxSink>,
    name: &JSXElementName<'_>,
) -> Result<Tag<'a>, JsxRefusal> {
    match name {
        JSXElementName::Identifier(identifier) => {
            let name = authored_name(cx, identifier.span, identifier.name.as_str())?;
            if name == "style" || !name.starts_with(|c: char| c.is_ascii_lowercase()) {
                return Err(JsxRefusal::Tag);
            }
            Ok(Tag::Element(name))
        }
        JSXElementName::IdentifierReference(reference) => {
            let name = authored_name(cx, reference.span, reference.name.as_str())?;
            if name.starts_with(|c: char| c.is_ascii_lowercase()) {
                return Ok(Tag::Element(name));
            }
            let children = child_policy(name);
            // Babel reserves exactly Fragment as a runtime helper, even when
            // an authored lexical binding has that same decoded spelling.
            if name == "Fragment" {
                return Ok(Tag::Runtime(ComponentRuntimeValue::Fragment, children));
            }
            let bound = reference.reference_id.get().is_some_and(|reference| {
                cx.file
                    .scoping
                    .is_some_and(|scoping| scoping.has_binding(reference))
            });
            Ok(if bound {
                Tag::Value(children)
            } else {
                Tag::Named(name, children)
            })
        }
        JSXElementName::MemberExpression(member) => {
            Ok(Tag::Value(child_policy(member.property.name.as_str())))
        }
        JSXElementName::NamespacedName(_) | JSXElementName::ThisExpression(_) => {
            Err(JsxRefusal::Tag)
        }
    }
}

fn authored_name<'a>(
    cx: &Cx<'a, '_, impl SyntaxSink>,
    at: oxc_span::Span,
    decoded: &str,
) -> Result<&'a str, JsxRefusal> {
    let authored = cx.slice(at)?;
    Ok(if authored == decoded {
        authored
    } else {
        cx.allocator.alloc_str(decoded)
    })
}

/// The exact pinned final-tag grammar, independent of the resolved value.
fn child_policy(name: &str) -> ComponentChildren {
    let fragment = name
        .strip_prefix('_')
        .unwrap_or(name)
        .strip_prefix("Fragment")
        .is_some_and(|tail| tail.bytes().all(|byte| byte.is_ascii_digit()));
    if name == "KeepAlive" || fragment {
        ComponentChildren::Array
    } else {
        ComponentChildren::Slots
    }
}
