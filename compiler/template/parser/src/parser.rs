//! Vue template parser.
//!
//! This parser uses the tokenizer to convert Vue templates into an AST.
//! It is split into submodules for organization:
//! - `element` - Element, text, interpolation, comment, and error processing
//! - `attribute` - Attribute and directive processing
//! - `callbacks` - Tokenizer callback implementation
//! - `whitespace` - Whitespace condensing logic

mod attribute;
#[cfg(test)]
mod attribute_entity_sink;
#[cfg(test)]
mod attribute_entity_witness;
mod callbacks;
#[cfg(test)]
mod closing_tags_tests;
#[cfg(test)]
mod compat_reference;
mod constructor;
mod delimiters;
#[cfg(test)]
mod duplicate_dialect_tests;
mod element;
mod entry;
#[cfg(test)]
mod experimental_tests;
mod expression;
mod frozen;
#[cfg(all(test, feature = "legacy"))]
mod legacy_tests;
#[cfg(all(test, feature = "native-lex-parity"))]
mod native_adapter_tests;
mod pending_text;
#[cfg(test)]
mod svg_title_tests;
#[cfg(test)]
mod table_component_tests;
mod template_syntax;
#[cfg(all(test, feature = "legacy"))]
mod tokenizer_authored_structure_witness;
#[cfg(all(test, feature = "legacy"))]
mod tokenizer_contract_tests;
#[cfg(all(test, feature = "legacy"))]
mod tokenizer_empty_value_witness;
#[cfg(all(test, feature = "legacy"))]
mod tokenizer_first_newline_witness;
#[cfg(test)]
mod v_pre_tests;
mod whitespace;
mod whitespace_context;

pub use entry::*;
#[doc(hidden)]
pub use expression::retain_slot_parameters_in;
#[doc(hidden)]
pub use frozen::FrozenElements;
#[doc(hidden)]
pub use template_syntax::{
    TemplateSyntax, TemplateSyntaxFacts, TemplateSyntaxRecord, TemplateSyntaxRole,
};
pub use whitespace_context::{
    current_legacy_line_breaks, current_vue2_preserve, current_whitespace_strategy,
    with_vue2_preserve_whitespace, with_whitespace_mode, with_whitespace_strategy,
};

#[cfg(test)]
mod first_newline_tests;
#[cfg(test)]
mod tests;

use vize_ast::{
    ElementNode, PropNode, RootNode, SourceLocation, TemplateChildNode,
    errors::CompilerError,
    options::{CustomElementMatcher, ParserOptions, TemplateSyntaxMode, WhitespaceStrategy},
};
use vize_shared_lib::{Allocator, ErrorCode, String, Vec, interner::Interner};

use vize_ir_l1::markup::Namespace;

use element::{note_html_tree_element_close, note_html_tree_element_open};
pub(in crate::parser) use pending_text::{PendingText, TextSlot};
use whitespace::{condense_whitespace, preserve_whitespace};

pub struct Parser<'a> {
    allocator: &'a Allocator,
    /// The compile's oxc arena pool: retained expression ASTs (Davinci P1-5)
    /// are parsed into it so they share the template tree's lifetime.
    oxc_allocator: &'a oxc_allocator::Allocator,
    source: &'a str,
    options: ParserOptions,
    custom_elements: CustomElementMatcher,
    /// Template syntax compatibility mode.
    template_syntax: TemplateSyntaxMode,
    /// Per-compile atoms for the computed names the parser synthesizes
    /// (camelized shorthand arguments, reconstructed `v-pre` attribute
    /// names). Verbatim names are source slices and never reach it.
    interner: Interner<'a>,
    /// Text run whose decoded bytes diverge from the source (entities), being
    /// accumulated before it is frozen into the node's `&'a str`. Buffering
    /// here keeps a run of N entities linear instead of recopying the run per
    /// entity; [`Parser::flush_pending_text`] runs at every tokenizer callback
    /// boundary that is not itself text, so nothing ever observes a stale node.
    pending_text: Option<PendingText>,
    /// A comment omitted from the public tree still terminates a Vue 2 text
    /// run. The next text callback must create a new node rather than merge
    /// across that authored boundary.
    split_text_after_removed_comment: bool,
    /// Current node stack
    stack: Vec<'a, ParserStackEntry<'a>>,
    /// Tags of the elements the nesting limit refused to descend into, in source
    /// order. They are attached to the tree as leaves instead of being pushed
    /// onto `stack`, so without this their end tags would find nothing to close
    /// and be reported as `InvalidEndTag` even though the source is correct.
    flattened_tags: Vec<'a, &'a str>,
    /// Tags closed by HTML tree construction before their authored end tag was
    /// reached. Their later end tags are redundant recovery fallout, not a new
    /// parser failure.
    implicitly_closed_tags: Vec<'a, ImplicitlyClosedTag<'a>>,
    /// Root node
    root: Option<RootNode<'a>>,
    /// Current element being parsed
    current_element: Option<CurrentElement<'a>>,
    /// Current attribute being parsed
    current_attr: Option<CurrentAttribute<'a>>,
    /// Current directive being parsed
    current_dir: Option<CurrentDirective<'a>>,
    /// Errors collected during parsing.
    ///
    /// Diagnostics own their message text (the arena/cache contract keeps
    /// owned strings out of arena containers), so this is a plain heap vector.
    errors: std::vec::Vec<CompilerError>,
    /// Whether in pre block
    in_pre: bool,
    /// Whether in v-pre block
    in_v_pre: bool,
    /// Compiler opt-in custody; backing storage is reserved only for frozen tags.
    frozen_elements: Option<Vec<'a, vize_shared_lib::Span>>,
    /// The same frozen-element spans, recorded without custody: every other
    /// parse decision stays the ordinary parse's.
    v_pre_elements: Option<Vec<'a, vize_shared_lib::Span>>,
    /// Demand-only syntax custody; native owners contain normally dropped diagnostics.
    template_syntax_facts: Option<template_syntax::TemplateSyntaxCapture<'a>>,
    /// Editor-only end-tag coordinates recorded by the original close callback.
    component_closing_tags: Option<ClosingTagCapture>,
    open_table_count: usize,
    open_p_count: usize,
    open_a_count: usize,
    open_button_count: usize,
    open_form_count: usize,
    /// Whether the parser is in full-HTML-document mode (petite-vue / standalone
    /// HTML). When set, the tokenizer tolerates the leading doctype declaration
    /// so a real document's `<!DOCTYPE html>` is not reported as a parse error.
    /// SFC `<template>` parsing leaves this `false` and stays byte-identical.
    document: bool,
}

/// Stack entry for tracking parent elements
#[derive(Debug)]
pub(super) struct ParserStackEntry<'a> {
    pub(super) element: ElementNode<'a>,
    pub(super) in_pre: bool,
    pub(super) in_v_pre: bool,
    pub(super) insertion: StackInsertion,
    pub(super) implicit: bool,
    pub(super) fostered_before: Vec<'a, TemplateChildNode<'a>>,
}

#[derive(Debug, Clone, Copy)]
pub(super) struct ImplicitlyClosedTag<'a> {
    pub(super) tag: &'a str,
    pub(super) depth: usize,
    pub(super) loc_start: u32,
    pub(super) loc_end: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum StackInsertion {
    Normal,
    Fostered,
}

/// Current element being parsed
pub(super) struct CurrentElement<'a> {
    pub(super) tag: &'a str,
    pub(super) tag_start: usize,
    pub(super) ns: Namespace,
    pub(super) is_self_closing: bool,
    pub(super) props: Vec<'a, PropNode<'a>>,
}

/// Current attribute being parsed
pub(super) struct CurrentAttribute<'a> {
    pub(super) name: &'a str,
    pub(super) name_start: usize,
    pub(super) name_end: usize,
    pub(super) value_start: Option<usize>,
    pub(super) value_end: Option<usize>,
    pub(super) value_content: Option<String>,
    pub(super) _marker: std::marker::PhantomData<&'a ()>,
}

/// Current directive being parsed
pub(super) struct CurrentDirective<'a> {
    pub(super) name: &'a str,
    pub(super) raw_name: &'a str,
    pub(super) name_start: usize,
    pub(super) name_end: usize,
    pub(super) arg: Option<(&'a str, usize, usize, bool)>, // (content, start, end, is_dynamic)
    pub(super) modifiers: Vec<'a, (&'a str, usize, usize)>,
    pub(super) value_start: Option<usize>,
    pub(super) value_end: Option<usize>,
    pub(super) value_content: Option<String>,
    pub(super) _marker: std::marker::PhantomData<&'a ()>,
}

type ClosingTagCapture = std::boxed::Box<vize_shared_lib::FxHashMap<u32, vize_shared_lib::Span>>;

impl<'a> Parser<'a> {
    /// Record component end tags without a second markup parse or a larger AST.
    #[doc(hidden)]
    pub fn parse_with_component_closing_tags(
        mut self,
    ) -> (
        RootNode<'a>,
        std::vec::Vec<CompilerError>,
        vize_shared_lib::FxHashMap<u32, vize_shared_lib::Span>,
    ) {
        self.component_closing_tags = Some(std::boxed::Box::default());
        let (root, errors, _, _, closing_tags) = self.parse_inner();
        (
            root,
            errors,
            closing_tags.map(|tags| *tags).unwrap_or_default(),
        )
    }

    /// Parse the source and return the AST
    pub fn parse(self) -> (RootNode<'a>, std::vec::Vec<CompilerError>) {
        let (root, errors, _, _, _) = self.parse_inner();
        (root, errors)
    }

    fn parse_inner(
        mut self,
    ) -> (
        RootNode<'a>,
        std::vec::Vec<CompilerError>,
        FrozenElements<'a>,
        Option<TemplateSyntaxFacts<'a>>,
        Option<ClosingTagCapture>,
    ) {
        // Initialize root node
        let allocator = self.allocator;
        let root = RootNode::new(allocator, self.source);
        self.root = Some(root);

        if !self.tokenize_template() {
            return self.into_frozen_result();
        }

        // Freeze the last text run before anything walks the finished tree.
        self.flush_pending_text();

        // Handle any unclosed elements
        self.handle_unclosed_elements();

        if let Some(ref mut root) = self.root {
            match current_whitespace_strategy(self.options.whitespace) {
                WhitespaceStrategy::Condense => {
                    condense_whitespace(allocator, &mut root.children, self.options.is_pre_tag);
                }
                WhitespaceStrategy::Preserve => {
                    preserve_whitespace(allocator, &mut root.children, self.options.is_pre_tag);
                }
            }
        }

        self.into_frozen_result()
    }

    /// Get source slice
    fn get_source(&self, start: usize, end: usize) -> &str {
        let (start, end) = self.normalize_span(start, end);
        self.source.get(start..end).unwrap_or_default()
    }

    /// Get a source slice tied to the arena lifetime (`get_source` narrows to
    /// `&self`); retained expression ASTs parse from `'a` text.
    fn get_source_retained(&self, start: usize, end: usize) -> &'a str {
        let (start, end) = self.normalize_span(start, end);
        self.source.get(start..end).unwrap_or_default()
    }

    fn normalize_span(&self, start: usize, end: usize) -> (usize, usize) {
        let mut start = self.clamp_to_char_boundary(start);
        let end = self.clamp_to_char_boundary(end);
        if start > end {
            start = end;
        }
        (start, end)
    }

    fn clamp_to_char_boundary(&self, offset: usize) -> usize {
        let mut offset = offset.min(self.source.len());
        while offset > 0 && !self.source.is_char_boundary(offset) {
            offset -= 1;
        }
        offset
    }

    /// Create a source location
    fn create_loc(&self, start: usize, end: usize) -> SourceLocation {
        let (start, end) = self.normalize_span(start, end);
        SourceLocation::new(start as u32, end as u32)
    }

    /// Add child to current context (stack top or root)
    fn add_child(&mut self, child: TemplateChildNode<'a>) {
        self.split_text_after_removed_comment = false;
        if let Some(entry) = self.stack.last_mut() {
            entry.element.children.push(child);
        } else if let Some(ref mut root) = self.root {
            root.children.push(child);
        }
    }

    fn add_fostered_child(&mut self, child: TemplateChildNode<'a>) {
        if let Some(table_index) = self.nearest_table_index()
            && let Some(table) = self.stack.get_mut(table_index)
        {
            table.fostered_before.push(child);
        } else {
            self.add_child(child);
        }
    }

    pub(super) fn push_stack_entry(&mut self, entry: ParserStackEntry<'a>) {
        note_html_tree_element_open(self, &entry.element);
        self.stack.push(entry);
    }

    pub(super) fn pop_stack_entry(&mut self) -> Option<ParserStackEntry<'a>> {
        let entry = self.stack.pop()?;
        note_html_tree_element_close(self, &entry.element);
        Some(entry)
    }

    /// Handle unclosed elements at end of parsing
    fn handle_unclosed_elements(&mut self) {
        self.report_unconsumed_implicit_end_tags();
        while let Some(entry) = self.pop_stack_entry() {
            if !entry.implicit && !Self::can_omit_end_tag(entry.element.tag) {
                let loc = entry.element.loc.clone();
                self.errors
                    .push(CompilerError::new(ErrorCode::MissingEndTag, Some(loc)));
            }

            self.emit_stack_entry(entry);
        }
    }
}
