//! The locals of a `defineProps` destructure.
//!
//! `const { a, b: c = 1, ...rest } = defineProps()` reads prop `a` as `a`,
//! prop `b` as `c` with default `1`, and the remaining props as `rest`. Vue
//! binds a local named like its key as a prop, a renamed local as an aliased
//! prop, and the rest object as a reactive constant.

use super::Names;
use super::bindings::{SetupBinding, SetupBindingKind};
use alloc::vec::Vec;
use oxc_ast::ast::{BindingPattern, ObjectPattern, PropertyKey};
use oxc_span::GetSpan;
use vize_shared_lib::Span;

/// One `defineProps` destructure. Spans are authored file coordinates.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PropsDestructure {
    /// The object pattern.
    pub pattern: Span,
    /// Destructured props in source order.
    pub fields: Vec<PropsField>,
    /// The rest element's identifier.
    pub rest: Option<Span>,
}

/// One destructured prop.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PropsField {
    /// The prop key's text: an identifier, or a string literal's contents.
    pub key: Span,
    /// The local identifier.
    pub local: Span,
    /// The default value expression.
    pub default: Option<Span>,
}

/// A destructure, its bindings, and each default by prop key.
type Destructured<'a> = (PropsDestructure, Vec<SetupBinding>, Vec<(&'a str, Span)>);

/// The destructure, its bindings and each default's prop key, or `None` for
/// a pattern Vue rejects (computed or numeric key, nested pattern) or one
/// whose string key cannot be represented as a Rust string (a lone surrogate).
pub(super) fn destructure<'a>(
    pattern: &ObjectPattern<'a>,
    names: &mut Names,
    mut authored: impl FnMut(oxc_span::Span) -> Span,
) -> Option<Destructured<'a>> {
    let mut fields = Vec::with_capacity(pattern.properties.len());
    let mut bindings = Vec::with_capacity(pattern.properties.len() + 1);
    let mut defaults = Vec::new();
    for property in &pattern.properties {
        let (key, key_span) = match &property.key {
            PropertyKey::StaticIdentifier(id) if !property.computed => (id.name.as_str(), id.span),
            PropertyKey::StringLiteral(literal) if !literal.lone_surrogates => (
                literal.value.as_str(),
                oxc_span::Span::new(literal.span.start + 1, literal.span.end - 1),
            ),
            _ => return None,
        };
        let (local, default) = match &property.value {
            BindingPattern::BindingIdentifier(id) => (id, None),
            BindingPattern::AssignmentPattern(assignment) => match &assignment.left {
                BindingPattern::BindingIdentifier(id) => (id, Some(assignment.right.span())),
                _ => return None,
            },
            _ => return None,
        };
        let kind = if local.name == key {
            SetupBindingKind::Props
        } else {
            SetupBindingKind::PropsAliased
        };
        let local_span = authored(local.span);
        let key_span = authored(key_span);
        names.record(local_span, local.name.as_str());
        names.record(key_span, key);
        let default = default.map(&mut authored);
        if let Some(default) = default {
            defaults.push((key, default));
        }
        fields.push(PropsField {
            key: key_span,
            local: local_span,
            default,
        });
        bindings.push(SetupBinding {
            name: local_span,
            kind,
            source: None,
        });
    }
    let rest = match pattern.rest.as_deref().map(|rest| &rest.argument) {
        None => None,
        Some(BindingPattern::BindingIdentifier(id)) => {
            let name = authored(id.span);
            names.record(name, id.name.as_str());
            bindings.push(SetupBinding {
                name,
                kind: SetupBindingKind::SetupReactiveConst,
                source: None,
            });
            Some(name)
        }
        Some(_) => return None,
    };
    let destructure = PropsDestructure {
        pattern: authored(pattern.span),
        fields,
        rest,
    };
    Some((destructure, bindings, defaults))
}
