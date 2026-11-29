//! Transform context for tracking state during AST-to-IR transformation.

use core::ops::Range;

use crate::ir::{BlockIRNode, IREffect, OperationNode};
use vize_atelier_core::{ElementNode, Namespace, TextNode, codegen::document::EmitDocument};
use vize_carton::{Allocator, FxHashMap, FxHashSet, String, Vec, interner::Interner};

/// Template anchors, collected only for map-requesting compiles (P3-9).
pub(crate) use crate::generate::spans::TemplateSpans;

/// Transform context
pub(crate) struct TransformContext<'a> {
    pub(crate) allocator: &'a Allocator,
    /// The source string node-loc spans index into, used to recover covered
    /// text from a `SourceLocation`.
    pub(crate) source: &'a str,
    pub(crate) scope_id: Option<String>,
    pub(crate) jsx_closure: bool,
    /// A JSX producer explicitly owns intrinsic node-value normalization.
    pub(crate) jsx_children: bool,
    /// Atoms for the names lowering computes rather than slices out of the
    /// source (camelized prop keys, builtin directive names).
    pub(crate) interner: Interner<'a>,
    temp_id: usize,
    pub(crate) templates: Vec<'a, &'a str>,
    pub(crate) template_namespaces: Vec<'a, Namespace>,
    pub(crate) element_template_map: FxHashMap<usize, usize>,
    pub(crate) standalone_text_elements: FxHashSet<usize>,
    non_reactive_scopes: usize,
    /// Lexical loop bodies, including descendants of transparent templates.
    pub(crate) for_depth: usize,
    /// Inline native/template descendants retain key-only once ownership.
    pub(crate) non_reactive_keys: bool,
    /// Preserve authored text anchors in structural slot bodies.
    pub(crate) structural_slot_spans: bool,
    /// Component slot bodies being lowered; their outlet fallbacks own boundaries.
    pub(crate) slot_content_depth: usize,
    pub(crate) diagnostics: std::vec::Vec<String>,
    /// Recoverable notices, such as an ignored `v-memo`.
    pub(crate) warnings: std::vec::Vec<String>,
    /// The last element asked whether its bindings merge into one
    /// `setDynamicProps`, by address; each binding of it asks again.
    pub(crate) merged_props_of: Option<(usize, bool)>,
    /// `Some` when a source map is requested.
    pub(crate) template_spans: Option<TemplateSpans>,
    /// Lower every child its parent's template string cannot hold from a
    /// template of its own (see [`crate::nesting`]). Set only for a template
    /// that has one, so every other template takes the ordinary paths.
    pub(crate) split_nesting: bool,
}

impl<'a> TransformContext<'a> {
    pub(crate) fn new(allocator: &'a Allocator, source: &'a str) -> Self {
        Self {
            allocator,
            source,
            scope_id: None,
            jsx_closure: false,
            jsx_children: false,
            interner: Interner::new(allocator),
            temp_id: 0,
            templates: Vec::new_in(&allocator),
            template_namespaces: Vec::new_in(&allocator),
            element_template_map: FxHashMap::default(),
            standalone_text_elements: FxHashSet::default(),
            non_reactive_scopes: 0,
            for_depth: 0,
            non_reactive_keys: false,
            structural_slot_spans: false,
            slot_content_depth: 0,
            diagnostics: std::vec::Vec::new(),
            warnings: std::vec::Vec::new(),
            merged_props_of: None,
            template_spans: None,
            split_nesting: false,
        }
    }

    pub(crate) fn next_id(&mut self) -> usize {
        let id = self.temp_id;
        self.temp_id += 1;
        id
    }

    /// `count` consecutive ids, in allocation order.
    pub(crate) fn reserve_ids(&mut self, count: usize) -> Range<usize> {
        let start = self.temp_id;
        self.temp_id += count;
        start..self.temp_id
    }

    pub(crate) fn add_template(
        &mut self,
        element_id: usize,
        template: impl Into<EmitDocument>,
    ) -> usize {
        self.add_template_in(element_id, template, Namespace::Html)
    }

    /// Register an element's template under the namespace the parser gave it.
    pub(crate) fn add_element_template(
        &mut self,
        element_id: usize,
        template: impl Into<EmitDocument>,
        el: &ElementNode<'_>,
    ) -> usize {
        self.add_template_in(element_id, template, el.ns)
    }

    fn add_template_in(
        &mut self,
        element_id: usize,
        template: impl Into<EmitDocument>,
        namespace: Namespace,
    ) -> usize {
        let template: EmitDocument = template.into();
        let template_index = self.templates.len();
        if let Some(spans) = self.template_spans.as_mut()
            && !template.links().is_empty()
        {
            spans.insert(template_index, template.links().to_vec());
        }
        // Template strings are assembled per element and effectively unique,
        // so they are frozen with a single arena copy rather than interned.
        self.templates
            .push(self.allocator.alloc_str(template.as_str()));
        self.template_namespaces.push(namespace);
        self.element_template_map.insert(element_id, template_index);
        template_index
    }

    /// An element's template string, anchored when a map is requested.
    #[inline(always)]
    pub(in crate::lower) fn element_template(
        &self,
        root: super::element::template::RootAttributes<'_, '_>,
    ) -> EmitDocument {
        let scope_id = self.scope_id.as_deref();
        if self.template_spans.is_some() {
            super::element::template::generate_element_template_spanned(
                root,
                scope_id,
                self.source,
                self.split_nesting,
            )
        } else {
            super::element::template::generate_element_template(
                root,
                scope_id,
                self.source,
                self.split_nesting,
            )
            .into()
        }
    }

    /// A standalone text node's template string, anchored when requested.
    pub(crate) fn text_template(&self, text: &TextNode<'_>) -> EmitDocument {
        match self.template_spans {
            Some(_) => EmitDocument::mapped(text.content, text.loc.span.start),
            None => EmitDocument::plain(text.content),
        }
    }

    pub(crate) fn enter_non_reactive_scope(&mut self) {
        self.non_reactive_scopes += 1;
    }

    pub(crate) fn exit_non_reactive_scope(&mut self) {
        self.non_reactive_scopes = self.non_reactive_scopes.saturating_sub(1);
    }

    pub(crate) fn is_non_reactive(&self) -> bool {
        self.non_reactive_scopes > 0
    }

    pub(crate) fn is_key_non_reactive(&self) -> bool {
        self.is_non_reactive() || self.non_reactive_keys
    }

    pub(crate) fn push_dynamic_operation(
        &mut self,
        block: &mut BlockIRNode<'a>,
        operation: OperationNode<'a>,
    ) {
        if self.is_non_reactive() {
            block.operation.push(operation);
            return;
        }

        let mut effect_ops = Vec::new_in(&self.allocator);
        effect_ops.push(operation);
        block.effect.push(IREffect {
            operations: effect_ops,
        });
    }

    pub(crate) fn push_warning(&mut self, message: impl Into<String>) {
        self.warnings.push(message.into());
    }
}
