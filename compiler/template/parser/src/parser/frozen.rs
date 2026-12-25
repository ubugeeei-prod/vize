//! Compiler-only custody of authored elements frozen by own or inherited v-pre.

use super::Parser;
use vize_ast::{RootNode, errors::CompilerError};
use vize_shared_lib::{Span, Vec};

/// Provenance from one existing parser walk, bound to its exact source buffer.
///
/// This trusts the original parser bundle used by a compiler owner; it does not
/// make publicly mutable AST nodes or their source field impossible to forge.
#[doc(hidden)]
#[derive(Debug)]
pub struct FrozenElements<'a> {
    source: &'a str,
    spans: &'a [Span],
}

impl<'a> FrozenElements<'a> {
    pub(super) fn new(source: &'a str, spans: &'a [Span]) -> Self {
        Self { source, spans }
    }

    /// Whether the parse froze no element: the template has no `v-pre`.
    #[doc(hidden)]
    pub fn is_empty(&self) -> bool {
        self.spans.is_empty()
    }

    /// Join only the original root and caller's exact borrowed source buffers.
    #[doc(hidden)]
    pub fn spans_for(&self, root_source: &str, caller_source: &str) -> Option<&'a [Span]> {
        (core::ptr::eq(self.source, root_source) && core::ptr::eq(self.source, caller_source))
            .then_some(self.spans)
    }
}

impl<'a> Parser<'a> {
    /// Opt in to frozen-element custody without changing the public parse tuple.
    #[doc(hidden)]
    pub fn parse_with_frozen_elements(
        mut self,
    ) -> (
        RootNode<'a>,
        std::vec::Vec<CompilerError>,
        FrozenElements<'a>,
    ) {
        self.frozen_elements = Some(Vec::new_in(&self.allocator));
        let (root, errors, frozen, _, _) = self.parse_inner();
        (root, errors, frozen)
    }

    /// Record the spans of elements frozen by own or inherited `v-pre`
    /// without frozen custody: names, heads and diagnostics stay the ordinary
    /// parse's. A compiler lane uses the spans to keep those elements plain.
    #[doc(hidden)]
    pub fn parse_with_v_pre_elements(
        mut self,
    ) -> (
        RootNode<'a>,
        std::vec::Vec<CompilerError>,
        FrozenElements<'a>,
    ) {
        self.v_pre_elements = Some(Vec::new_in(&self.allocator));
        let (root, errors, frozen, _, _) = self.parse_inner();
        (root, errors, frozen)
    }

    /// An element that carries `v-pre` or sits in a `v-pre` subtree. Under
    /// the compiler lanes its tag stays the plain element Vue keeps it as (a
    /// component or `<slot>` spelling is not resolved), and an opted-in parse
    /// records its span.
    #[cold]
    #[inline(never)]
    pub(in crate::parser) fn freeze_element(&mut self, element: &mut vize_ast::ElementNode<'a>) {
        if self.literal_v_pre_tags() {
            element.tag_type = vize_ast::ElementType::Element;
        }
        if let Some(spans) = self
            .frozen_elements
            .as_mut()
            .or(self.v_pre_elements.as_mut())
        {
            spans.push(element.loc.span);
        }
    }

    pub(super) fn into_frozen_result(
        mut self,
    ) -> (
        RootNode<'a>,
        std::vec::Vec<CompilerError>,
        FrozenElements<'a>,
        Option<super::TemplateSyntaxFacts<'a>>,
        Option<super::ClosingTagCapture>,
    ) {
        let source = self.source;
        let syntax = self
            .template_syntax_facts
            .take()
            .map(|capture| super::TemplateSyntaxFacts::new(source, capture));
        let spans = self
            .frozen_elements
            .take()
            .or_else(|| self.v_pre_elements.take())
            .map(Vec::into_arena_slice)
            .unwrap_or(&[]);
        let closing_tags = self.component_closing_tags.take();
        let (root, errors) = self.into_result();
        (
            root,
            errors,
            FrozenElements::new(source, spans),
            syntax,
            closing_tags,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::Parser;
    use vize_shared_lib::Allocator;

    #[test]
    fn opted_in_spans_bind_source_and_literal_classification_is_compiler_only() {
        let source =
            "<div v-pre><span><Child is=\"vue:Child\"></Child></span></div><Child></Child>";
        let arena = Allocator::new();
        let (root, errors, frozen) = Parser::new(&arena, source).parse_with_frozen_elements();
        let (control, control_errors) = Parser::new(&arena, source).parse();
        assert_ne!(
            vize_shared_lib::cstr!("{root:?}"),
            vize_shared_lib::cstr!("{control:?}")
        );
        let vize_ast::TemplateChildNode::Element(owner) = &root.children[0] else {
            panic!("owner")
        };
        let vize_ast::TemplateChildNode::Element(span) = &owner.children[0] else {
            panic!("span")
        };
        let vize_ast::TemplateChildNode::Element(child) = &span.children[0] else {
            panic!("Child")
        };
        assert_eq!(child.tag_type, vize_ast::ElementType::Element);
        let vize_ast::TemplateChildNode::Element(owner) = &control.children[0] else {
            panic!("owner")
        };
        let vize_ast::TemplateChildNode::Element(span) = &owner.children[0] else {
            panic!("span")
        };
        let vize_ast::TemplateChildNode::Element(child) = &span.children[0] else {
            panic!("Child")
        };
        assert_eq!(child.tag_type, vize_ast::ElementType::Component);
        assert_eq!(
            vize_shared_lib::cstr!("{errors:?}"),
            vize_shared_lib::cstr!("{control_errors:?}")
        );
        assert!(errors.is_empty(), "{errors:?}");
        assert_eq!(
            frozen
                .spans
                .iter()
                .map(|span| span.slice(source))
                .collect::<std::vec::Vec<_>>(),
            ["<div v-pre>", "<span>", "<Child is=\"vue:Child\">"],
        );
        assert_eq!(frozen.spans_for(root.source, source), Some(frozen.spans));
        let copy = source.to_owned();
        assert_eq!(frozen.spans_for(&copy, source), None);
        assert_eq!(frozen.spans_for(root.source, &copy), None);
    }

    #[test]
    fn opening_ownership_survives_html_scope_recovery_without_changing_recovery() {
        let source = "<p v-pre><div><Child></Child></div><p></p>";
        let arena = Allocator::new();
        // HTML scope recovery runs only under HTML tree construction.
        let options = || vize_ast::options::ParserOptions {
            html_tree_construction: true,
            ..vize_ast::options::ParserOptions::default()
        };
        let (root, errors, frozen) =
            Parser::with_options(&arena, source, options()).parse_with_frozen_elements();
        let (control, control_errors) = Parser::with_options(&arena, source, options()).parse();
        assert_eq!(
            vize_shared_lib::cstr!("{root:?}"),
            vize_shared_lib::cstr!("{control:?}")
        );
        assert_eq!(
            vize_shared_lib::cstr!("{errors:?}"),
            vize_shared_lib::cstr!("{control_errors:?}")
        );
        assert_eq!(
            frozen
                .spans
                .iter()
                .map(|span| span.slice(source))
                .collect::<std::vec::Vec<_>>(),
            ["<p v-pre>", "<div>"],
        );
        assert!(
            frozen
                .spans
                .windows(2)
                .all(|pair| pair[0].start < pair[1].start)
        );
    }

    #[test]
    fn v_pre_spans_without_custody_leave_the_ordinary_parse_unchanged() {
        let source = "<div v-pre :x=\"1\" @y=\"z\"><Child>{{ a }}</Child></div><Child></Child>";
        let arena = Allocator::new();
        let (root, errors, frozen) = Parser::new(&arena, source).parse_with_v_pre_elements();
        let (control, control_errors) = Parser::new(&arena, source).parse();
        assert_eq!(
            vize_shared_lib::cstr!("{root:?}"),
            vize_shared_lib::cstr!("{control:?}")
        );
        assert_eq!(
            vize_shared_lib::cstr!("{errors:?}"),
            vize_shared_lib::cstr!("{control_errors:?}")
        );
        assert_eq!(
            frozen
                .spans
                .iter()
                .map(|span| span.slice(source))
                .collect::<std::vec::Vec<_>>(),
            ["<div v-pre :x=\"1\" @y=\"z\">", "<Child>"],
        );
        assert_eq!(frozen.spans_for(root.source, source), Some(frozen.spans));
    }

    #[test]
    fn normal_opt_in_is_empty_and_default_parser_disables_collection() {
        let source = "<Child :id=\"active\"></Child>";
        let arena = Allocator::new();
        assert!(Parser::new(&arena, source).frozen_elements.is_none());
        assert!(Parser::new(&arena, source).v_pre_elements.is_none());
        let (root, errors, frozen) = Parser::new(&arena, source).parse_with_frozen_elements();
        assert!(errors.is_empty(), "{errors:?}");
        assert_eq!(frozen.spans_for(root.source, source), Some(&[][..]));
    }

    #[test]
    #[cfg(feature = "legacy")]
    fn compiler_head_locations_do_not_change_the_original_default_v_pre_results() {
        use vize_ast::{PropNode, TemplateChildNode};

        macro_rules! before {
            ($name:literal) => {
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/tests/_fixtures/v_pre_name_locations/",
                    $name
                ))
            };
        }

        for (source, historical_ast, historical_errors, original_end, head_end) in [
            (
                "<p v-pre :title='value'>{{ literal }}<i @click='f'>{{nested}}</i></p>{{normal}}",
                before!("case-0.before.ast.txt"),
                before!("case-0.before.errors.txt"),
                23,
                15,
            ),
            (
                "<p v-pre :broken='unfinished",
                before!("case-7.before.ast.txt"),
                before!("case-7.before.errors.txt"),
                28,
                16,
            ),
        ] {
            let arena = Allocator::new();
            let (root, errors) = Parser::new(&arena, source).parse();
            assert_eq!(vize_shared_lib::cstr!("{root:#?}"), historical_ast);
            assert_eq!(vize_shared_lib::cstr!("{errors:#?}"), historical_errors);
            let (compiler_root, compiler_errors, frozen) =
                Parser::new(&arena, source).parse_with_frozen_elements();
            assert_eq!(
                vize_shared_lib::cstr!("{compiler_errors:#?}"),
                historical_errors
            );
            assert_eq!(
                frozen.spans_for(compiler_root.source, source),
                Some(frozen.spans)
            );
            for (tree, end) in [(&root, original_end), (&compiler_root, head_end)] {
                let Some(TemplateChildNode::Element(element)) = tree.children.first() else {
                    panic!("original literal p");
                };
                let Some(PropNode::Attribute(attribute)) = element.props.first() else {
                    panic!("original frozen attribute");
                };
                assert_eq!(attribute.name_loc.span.start, 9);
                assert_eq!(attribute.name_loc.span.end, end);
                assert_eq!(attribute.loc.span.end, original_end);
            }
        }
    }
}
