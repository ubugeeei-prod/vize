//! Original listener headers for document-shaped configured policy.
//! Native JSX keeps its explicit retained-tree fallback until original listener
//! observations have a qualified native producer. Projected On ops already keep
//! the genuine lowered event, modifier list and whole directive extent.

use super::{MarkupDirective, MarkupDocument, MarkupDocumentInner, MarkupElement};
use crate::context::LintContext;
use crate::diagnostic::LintDiagnostic;
use crate::ir::ByteRange;
use vize_l0::Span;
use vize_l1::framework::vue::directive::{
    ArgSyntax, DirectivePrefix, DirectiveSyntax, VueDirectives,
};
use vize_l1::markup::{Attribute, Element};

#[derive(Clone, Copy)]
enum ListenerElement<'a> {
    Surface(&'a Element<'a>),
    Markup(MarkupElement<'a>),
}

#[derive(Clone, Copy)]
enum ListenerInner<'a> {
    Surface { name: &'a str, modifiers: Span },
    Directive(MarkupDirective<'a>),
}

pub(crate) struct LintListener<'a> {
    element: ListenerElement<'a>,
    pub(crate) name: &'a str,
    pub(crate) range: ByteRange,
    inner: ListenerInner<'a>,
}

impl<'a> LintListener<'a> {
    pub(super) fn from_surface(
        element: &'a Element<'a>,
        source: &'a str,
        attribute: &'a Attribute<'a>,
    ) -> Option<Self> {
        let name = attribute.name.text;
        let directive = VueDirectives.decompose(name, 0).ok()??;
        if directive.prefix != DirectivePrefix::On
            && !(directive.prefix == DirectivePrefix::Full && directive.name.slice(name) == "on")
        {
            return None;
        }
        let ArgSyntax::Static(argument) = directive.arg? else {
            return None;
        };
        Some(Self {
            element: ListenerElement::Surface(element),
            name: argument.slice(name),
            range: super::lint_headers::attribute_range(source, attribute),
            inner: ListenerInner::Surface {
                name,
                modifiers: directive.modifiers,
            },
        })
    }

    pub(super) fn from_directive(
        element: MarkupElement<'a>,
        directive: MarkupDirective<'a>,
    ) -> Option<Self> {
        if !directive.name_eq("on") {
            return None;
        }
        let name = directive.arg_name()?;
        if !directive.is_static_arg_exact(name) {
            return None;
        }
        Some(Self {
            element: ListenerElement::Markup(element),
            name,
            range: directive.range(),
            inner: ListenerInner::Directive(directive),
        })
    }

    pub(crate) fn tag(&self) -> &str {
        match &self.element {
            ListenerElement::Surface(element) => element.tag(),
            ListenerElement::Markup(element) => element.tag(),
        }
    }

    pub(crate) fn has_modifier(&self, wanted: &str) -> bool {
        match self.inner {
            ListenerInner::Surface { name, modifiers } => modifiers
                .slice(name)
                .split('.')
                .any(|part| !part.is_empty() && part == wanted),
            ListenerInner::Directive(directive) => directive.has_modifier(wanted),
        }
    }
}

impl<'a> MarkupDocument<'a> {
    pub(crate) fn ensure_original_listener_syntax(&self, ctx: &mut LintContext<'_>) -> bool {
        let supported = match self.inner {
            // Public Relief hooks read the actual supplied nodes, including
            // caller canonicalizations; source slices cannot override them.
            MarkupDocumentInner::Relief(_) => true,
            MarkupDocumentInner::Jsx { .. } => false,
            MarkupDocumentInner::L2(markup) => markup.has_original_listener_syntax(ctx.source),
        };
        if !supported {
            ctx.report_operational(LintDiagnostic::error(
                "parser/jsx",
                "Original listener syntax is unavailable for selected lint rules; use the source lint entry point.",
                0,
                0,
            ));
        }
        supported
    }

    pub(crate) fn walk_lint_listeners(&self, visitor: &mut impl FnMut(LintListener<'a>)) {
        if let MarkupDocumentInner::L2(doc) = self.inner
            && let Some(syntax) = doc.jsx_syntax
            && syntax.lowered().l2.as_ref().is_ok_and(|root| root.native)
        {
            MarkupDocument::new(&syntax.lowered().root, self.syntax).walk_lint_listeners(visitor);
            return;
        }
        self.walk_lint_headers(&mut |header| header.walk_listeners(visitor));
    }
}
