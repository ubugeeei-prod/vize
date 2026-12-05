//! Borrowed normal-surface attributes for source-shaped document rules.
//!
//! The normal L1 tree retains the established repairs and frozen spellings.
//! Embedded markup keeps its existing attribute projection; no Relief nodes,
//! expression indexes, value decoders or attribute vectors are constructed.

use super::l2::surface::{attr_span, offset_in, token_range};
use super::lint_listeners::LintListener;
use super::{MarkupBindingKind, MarkupDocument, MarkupDocumentInner, MarkupElement};
use crate::context::{CallbackSite, LintContext};
use crate::ir::ByteRange;
use vize_l1::framework::vue::directive::{DirectivePrefix, DirectiveSyntax, VueDirectives};
use vize_l1::markup::{Attribute, Element, SurfaceChild};

#[derive(Clone, Copy)]
enum HeaderInner<'a> {
    Surface {
        element: &'a Element<'a>,
        source: &'a str,
        frozen: bool,
    },
    Markup(MarkupElement<'a>),
}

/// One borrowed header, never a reconstructed element or attribute vector.
#[derive(Clone, Copy)]
pub(crate) struct LintHeader<'a> {
    inner: HeaderInner<'a>,
}

/// The raw static attribute name and both established report ranges.
pub(crate) struct LintHeaderAttribute<'a> {
    pub(crate) name: &'a str,
    pub(crate) name_range: ByteRange,
    pub(crate) range: ByteRange,
}

impl<'a> LintHeader<'a> {
    pub(crate) fn walk_listeners(&self, visitor: &mut impl FnMut(LintListener<'a>)) {
        match self.inner {
            HeaderInner::Surface {
                element,
                source,
                frozen,
            } => {
                if frozen {
                    return;
                }
                for attribute in &element.open.attrs {
                    if let Some(listener) = LintListener::from_surface(element, source, attribute) {
                        visitor(listener);
                    }
                }
            }
            HeaderInner::Markup(element) => element.walk_directives(&mut |directive| {
                if let Some(listener) = LintListener::from_directive(element, directive) {
                    visitor(listener);
                }
            }),
        }
    }

    pub(crate) fn walk_static_attributes(
        &self,
        markup_source: &str,
        visitor: &mut impl FnMut(LintHeaderAttribute<'_>),
    ) {
        match self.inner {
            HeaderInner::Surface {
                element,
                source,
                frozen,
            } => {
                for attribute in &element.open.attrs {
                    let directive = VueDirectives
                        .decompose(attribute.name.text, 0)
                        .ok()
                        .flatten();
                    if (frozen && is_v_pre(attribute.name.text)) || (!frozen && directive.is_some())
                    {
                        continue;
                    }
                    visitor(LintHeaderAttribute {
                        name: attribute.name.text,
                        name_range: token_range(source, &attribute.name),
                        range: attribute_range(source, attribute),
                    });
                }
            }
            HeaderInner::Markup(element) => element.walk_attributes(&mut |attribute| {
                let name_range = attribute.name_range();
                let name = attribute.lint_header_name(markup_source, name_range);
                visitor(LintHeaderAttribute {
                    name,
                    name_range,
                    range: attribute.range(),
                });
            }),
        }
    }
}

impl<'a> MarkupDocument<'a> {
    /// Exact authored key findings on a template without its own list directive.
    /// Select the L1 plane once, keeping its per-header query independent of
    /// embedded markup's normalized attribute projection.
    pub(crate) fn walk_template_keys<'ctx>(
        &self,
        lint: &mut LintContext<'ctx>,
        visitor: &mut impl FnMut(&mut LintContext<'ctx>, ByteRange),
    ) {
        if let MarkupDocumentInner::L2(doc) = self.inner
            && let Some(surface) = doc.surface
        {
            if let Some(headers) = doc.completed_lint_headers() {
                for header in headers {
                    if let Some(frozen) = header.lint_header_frozen() {
                        walk_surface_template_keys(
                            header.element,
                            doc.source,
                            frozen,
                            lint,
                            visitor,
                        );
                    }
                }
            } else {
                walk_surface(
                    &surface.children,
                    doc.source,
                    false,
                    &mut |element, source, frozen| {
                        walk_surface_template_keys(element, source, frozen, lint, visitor);
                    },
                );
            }
            return;
        }
        self.walk_tree(
            &mut |element| walk_markup_template_keys(element, lint, visitor),
            &mut |_| {},
        );
    }

    /// Visit the normal L1 attribute plane used by the compatibility linter.
    pub(crate) fn walk_lint_headers(&self, visitor: &mut impl FnMut(LintHeader<'a>)) {
        if let MarkupDocumentInner::L2(doc) = self.inner
            && let Some(surface) = doc.surface
        {
            walk_surface(
                &surface.children,
                doc.source,
                false,
                &mut |element, source, frozen| {
                    visitor(LintHeader {
                        inner: HeaderInner::Surface {
                            element,
                            source,
                            frozen,
                        },
                    });
                },
            );
            return;
        }
        self.walk_tree(
            &mut |element| {
                visitor(LintHeader {
                    inner: HeaderInner::Markup(element),
                })
            },
            &mut |_| {},
        );
    }
}

fn walk_surface_template_keys<'ctx>(
    element: &Element<'_>,
    source: &str,
    frozen: bool,
    lint: &mut LintContext<'ctx>,
    visitor: &mut impl FnMut(&mut LintContext<'ctx>, ByteRange),
) {
    if element.tag() != "template"
        || (!frozen
            && element
                .open
                .attrs
                .iter()
                .any(|attribute| is_for_directive(attribute.name.text)))
    {
        return;
    }
    let mut attributes = element.open.attrs.iter().filter(|attribute| {
        attribute.name.text == "key" || (!frozen && is_bound_template_key(attribute.name.text))
    });
    let Some(first) = attributes.next() else {
        return;
    };
    let start = offset_in(source, element.open.lt_name.text);
    // All these findings belong to the same original element visit. Keep its
    // nonconsuming publication site active through the attribute sequence.
    lint.at_callback_site(CallbackSite::Element(start), |lint| {
        for attribute in std::iter::once(first).chain(attributes) {
            let span = attr_span(source, attribute);
            visitor(lint, ByteRange::new(span.start, span.end));
        }
    });
}

fn walk_markup_template_keys<'ctx>(
    element: MarkupElement<'_>,
    lint: &mut LintContext<'ctx>,
    visitor: &mut impl FnMut(&mut LintContext<'ctx>, ByteRange),
) {
    if element.tag() != "template" || element.has_own_v_for() {
        return;
    }
    element.walk_bindings(&mut |binding| {
        if binding.arg_name() == Some("key")
            && (binding.kind() == MarkupBindingKind::Attribute
                || (binding.kind() == MarkupBindingKind::Bind && binding.argument_is_static()))
        {
            lint.at_callback_site(CallbackSite::Element(element.range().start), |lint| {
                visitor(lint, binding.range())
            });
        }
    });
}

fn walk_surface<'a>(
    children: &'a [SurfaceChild<'a>],
    source: &'a str,
    inherited_frozen: bool,
    visitor: &mut impl FnMut(&'a Element<'a>, &'a str, bool),
) {
    for child in children {
        let SurfaceChild::Element(element) = child else {
            continue;
        };
        vize_l0::ensure_sufficient_stack(|| {
            if element.open.is_ignored_start() {
                if !element.children.is_empty() {
                    walk_surface(&element.children, source, inherited_frozen, visitor);
                }
                return;
            }
            let frozen = inherited_frozen
                || element.open.is_verbatim()
                || element
                    .open
                    .attrs
                    .iter()
                    .any(|attribute| is_v_pre(attribute.name.text));
            visitor(element, source, frozen);
            if !element.children.is_empty() {
                walk_surface(&element.children, source, frozen, visitor);
            }
        });
    }
}

// These queries classify the already authoritative L1 attribute-name token.
// A full directive value carries argument/modifier strings these two boolean
// questions do not read. Keep their exact lexical boundaries and leave frozen
// syntax and embedded markup on their established paths.
#[inline]
fn is_for_directive(name: &str) -> bool {
    name.strip_prefix("v-for")
        .is_some_and(|tail| tail.is_empty() || tail.starts_with(':') || tail.starts_with('.'))
}

#[inline]
fn is_bound_template_key(name: &str) -> bool {
    name.strip_prefix(':')
        .or_else(|| name.strip_prefix('.'))
        .or_else(|| name.strip_prefix("v-bind:"))
        .and_then(|argument| argument.strip_prefix("key"))
        .is_some_and(|tail| tail.is_empty() || tail.starts_with('.'))
}

#[inline]
pub(in crate::markup) fn is_v_pre(name: &str) -> bool {
    // Full directive names begin with v-. Keep the complete framework parse
    // for possible v-pre tokens, including its recovered/invalid-tail policy.
    if !name.starts_with("v-pre") {
        return false;
    }
    VueDirectives
        .decompose(name, 0)
        .ok()
        .flatten()
        .is_some_and(|directive| {
            directive.prefix == DirectivePrefix::Full && directive.name.slice(name) == "pre"
        })
}

pub(super) fn attribute_range(source: &str, attribute: &Attribute<'_>) -> ByteRange {
    let start = offset_in(source, attribute.name.text);
    let end = attribute.value.as_ref().map_or_else(
        || start + attribute.name.text.len() as u32,
        |value| {
            value.close_quote.as_ref().map_or_else(
                || token_range(source, &value.content).end,
                |quote| token_range(source, quote).end,
            )
        },
    );
    ByteRange::new(start, end)
}

#[cfg(test)]
mod template_key_tests;

#[cfg(test)]
mod shared_tests;
