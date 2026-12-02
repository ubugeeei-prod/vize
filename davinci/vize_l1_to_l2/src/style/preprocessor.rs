//! Literal stylesheet rules lowered from each preprocessor's original grammar.
//!
//! This is an explicit, bounded input: it does not evaluate variables, imports,
//! mixins, functions or interpolation. A refusal discards every expanded rule.

use super::syntax;
use alloc::{collections::BTreeSet, vec::Vec};
use vize_l0::{SourceBlock, Span, String};
use vize_l1::{
    container::vue::StyleView,
    css::{
        StyleNodeKind,
        lang::{OriginalStyleStructure, StyleLanguage, StyleObservation},
        local_selector_names,
    },
};
use vize_l2::style::{EndScopedRuleIssue, EndScopedRuleProgram, Property, RuleRun};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LiteralStyleRefusal {
    Language,
    IncompleteStructure,
    Comment(Span),
    Selector(Span),
    Statement(Span),
    Indentation(Span),
    Value(Span),
    DeclarationAfterNestedRule(Span),
    Expansion(Span),
}

struct Selector {
    text: String,
    span: Span,
    group: usize,
    nested: bool,
    child_indent: Option<usize>,
}

/// Complete classes proved by one original style's entire literal admission.
///
/// No raw expanded program, detached source block or caller-supplied names can
/// construct this proof. The ordinary original-language observation remains
/// available independently, with its existing conservative completeness.
pub struct LiteralStyleClasses<'a> {
    block: SourceBlock<'a>,
    container_index: usize,
    names: BTreeSet<String>,
}

impl<'a> LiteralStyleClasses<'a> {
    pub const fn block(&self) -> SourceBlock<'a> {
        self.block
    }

    pub const fn container_index(&self) -> usize {
        self.container_index
    }

    pub const fn names(&self) -> &BTreeSet<String> {
        &self.names
    }

    /// Match the same original root, block extent and authored container order.
    /// Equal bytes in a different allocation are not the same source owner.
    pub fn is_for_style(&self, style: StyleView<'_, '_>) -> bool {
        self.container_index == style.container_index()
            && self.block.span() == style.block().span()
            && core::ptr::eq(self.block.root_source(), style.source())
            && core::ptr::eq(self.block.source(), style.block().source())
    }
}

/// Native input observations and the complete result of one literal admission.
/// Its class proof is present only when every original node was admitted.
pub struct LiteralStyleLowering<'a> {
    language: StyleLanguage,
    observation: StyleObservation<'a>,
    product: Result<(EndScopedRuleProgram<'a>, LiteralStyleClasses<'a>), LiteralStyleRefusal>,
}

impl<'a> LiteralStyleLowering<'a> {
    pub fn into_parts(
        self,
    ) -> (
        StyleLanguage,
        StyleObservation<'a>,
        Result<(EndScopedRuleProgram<'a>, LiteralStyleClasses<'a>), LiteralStyleRefusal>,
    ) {
        (self.language, self.observation, self.product)
    }
}

/// Admit only a genuine original style and keep its unchanged observations.
///
/// Class extraction uses the same resolved selectors as lowering, including
/// selectors without declarations. It adds a class-set traversal/allocation;
/// neither this proof nor the neutral program claims an unmeasured cost.
pub fn lower_literal_preprocessor_products<'a, R>(
    style: StyleView<'_, 'a>,
    visit: impl FnOnce(OriginalStyleStructure<'_, 'a>) -> R,
) -> Result<(LiteralStyleLowering<'a>, R), LiteralStyleRefusal> {
    let language = vize_l1::container::lang::style_lang(
        style
            .attrs()
            .iter()
            .find(|attr| attr.name == "lang")
            .and_then(|attr| attr.value),
    )
    .map_err(|_| LiteralStyleRefusal::Language)?;
    if language == StyleLanguage::Css {
        return Err(LiteralStyleRefusal::Language);
    }
    let (observation, (product, result)) =
        StyleObservation::read_with_product(language, style.block(), |structure| {
            let product = lower(structure).and_then(|(program, selectors)| {
                let mut names = BTreeSet::new();
                for selector in selectors.iter().flatten() {
                    names.extend(
                        local_selector_names(&selector.text)
                            .ok_or(LiteralStyleRefusal::Selector(selector.span))?,
                    );
                }
                Ok((
                    program,
                    LiteralStyleClasses {
                        block: style.block(),
                        container_index: style.container_index(),
                        names,
                    },
                ))
            });
            (product, visit(structure))
        });
    Ok((
        LiteralStyleLowering {
            language,
            observation,
            product,
        },
        result,
    ))
}

/// Read the real selected dialect's retained tree, never rewritten CSS.
pub fn lower_literal_preprocessor_style<'a>(
    style: OriginalStyleStructure<'_, 'a>,
) -> Result<EndScopedRuleProgram<'a>, LiteralStyleRefusal> {
    lower(style).map(|(program, _)| program)
}

fn lower<'a>(
    style: OriginalStyleStructure<'_, 'a>,
) -> Result<(EndScopedRuleProgram<'a>, Vec<Option<Selector>>), LiteralStyleRefusal> {
    if style.language() == StyleLanguage::Css {
        return Err(LiteralStyleRefusal::Language);
    }
    let sheet = style.sheet();
    if !sheet.is_balanced() || !sheet.is_terminated() {
        return Err(LiteralStyleRefusal::IncompleteStructure);
    }
    if let Some(comment) = sheet.comments().first() {
        return Err(LiteralStyleRefusal::Comment(comment.span()));
    }
    let mut selectors: Vec<Option<Selector>> = Vec::with_capacity(sheet.nodes().len());
    let mut runs: Vec<RuleRun<'a>> = Vec::new();
    let mut previous = None;
    let mut budget = sheet.source().len().saturating_mul(32).max(256);
    for (index, node) in sheet.nodes().iter().enumerate() {
        let owner = node.parent();
        let span = node.prelude();
        if sheet.is_indented() {
            let at = span
                .start
                .checked_sub(style.block().start())
                .ok_or(LiteralStyleRefusal::Indentation(span))? as usize;
            let before = sheet
                .source()
                .get(..at)
                .ok_or(LiteralStyleRefusal::Indentation(span))?;
            let from = before.rfind('\n').map_or(0, |at| at + 1);
            let prefix = before
                .get(from..)
                .ok_or(LiteralStyleRefusal::Indentation(span))?;
            if !prefix.bytes().all(|byte| byte == b' ') {
                return Err(LiteralStyleRefusal::Indentation(span));
            }
            if let Some(parent) = owner
                .and_then(|id| selectors.get_mut(id))
                .and_then(Option::as_mut)
            {
                if parent
                    .child_indent
                    .is_some_and(|indent| indent != prefix.len())
                {
                    return Err(LiteralStyleRefusal::Indentation(span));
                }
                parent.child_indent = Some(prefix.len());
            } else if !prefix.is_empty() {
                return Err(LiteralStyleRefusal::Indentation(span));
            }
        }
        if node.is_interpolated() {
            return Err(LiteralStyleRefusal::Statement(span));
        }
        match sheet.kind(node) {
            StyleNodeKind::Rule if node.block().is_some() => {
                let parent = owner
                    .and_then(|id| selectors.get_mut(id))
                    .and_then(Option::as_mut);
                let selector = syntax::selector(
                    sheet.text(span),
                    parent.as_ref().map(|parent| parent.text.as_str()),
                )
                .ok_or(LiteralStyleRefusal::Selector(span))?;
                budget = budget
                    .checked_sub(selector.len())
                    .ok_or(LiteralStyleRefusal::Expansion(span))?;
                let group = parent.as_ref().map_or(index, |parent| parent.group);
                if let Some(parent) = parent {
                    parent.nested = true;
                }
                selectors.push(Some(Selector {
                    text: selector,
                    span,
                    group,
                    nested: false,
                    child_indent: None,
                }));
                previous = None;
            }
            StyleNodeKind::Declaration { name, value } if node.block().is_none() => {
                let parent = owner
                    .and_then(|id| selectors.get(id))
                    .and_then(Option::as_ref)
                    .ok_or(LiteralStyleRefusal::Statement(span))?;
                // Preprocessors differ in how declarations following nested
                // rules are ordered. Admit only their common ordering.
                if parent.nested {
                    return Err(LiteralStyleRefusal::DeclarationAfterNestedRule(span));
                }
                let property = sheet.text(name);
                if !syntax::identifier(property) {
                    return Err(LiteralStyleRefusal::Statement(name));
                }
                let mut resolved = String::default();
                for atom in sheet.text(value).split_ascii_whitespace() {
                    // Stylus has implicit predefined identifiers (for
                    // example PI). Only numeric and color atoms are proven
                    // literal there without a variable-resolution pass.
                    if !syntax::literal(atom)
                        || (style.language() == StyleLanguage::Stylus
                            && atom
                                .as_bytes()
                                .first()
                                .is_some_and(|byte| byte.is_ascii_alphabetic() || *byte == b'_'))
                    {
                        return Err(LiteralStyleRefusal::Value(value));
                    }
                    let space = usize::from(!resolved.is_empty());
                    budget = budget
                        .checked_sub(atom.len() + space)
                        .ok_or(LiteralStyleRefusal::Expansion(value))?;
                    if space != 0 {
                        resolved.push(' ');
                    }
                    resolved.push_str(atom);
                }
                if resolved.is_empty() {
                    return Err(LiteralStyleRefusal::Value(value));
                }
                if previous != owner {
                    budget = budget
                        .checked_sub(parent.text.len())
                        .ok_or(LiteralStyleRefusal::Expansion(span))?;
                    runs.push(RuleRun {
                        selector: parent.text.clone(),
                        selector_span: parent.span,
                        group: parent.group,
                        declarations: Vec::new(),
                    });
                }
                runs.last_mut()
                    .ok_or(LiteralStyleRefusal::Statement(span))?
                    .declarations
                    .push(Property {
                        name: property,
                        value: resolved,
                        name_span: name,
                        value_span: value,
                    });
                previous = owner;
                selectors.push(None);
            }
            _ => return Err(LiteralStyleRefusal::Statement(span)),
        }
    }
    EndScopedRuleProgram::new(style.block(), runs)
        .map(|program| (program, selectors))
        .map_err(|issue| match issue {
            EndScopedRuleIssue::Selector(span) => LiteralStyleRefusal::Selector(span),
            EndScopedRuleIssue::Provenance(span) => LiteralStyleRefusal::Statement(span),
        })
}
