//! Literal stylesheet rules lowered from each preprocessor's original grammar.
//!
//! This is an explicit, bounded input: it does not evaluate variables, imports,
//! mixins, functions or interpolation. A refusal discards every expanded rule.

use super::syntax;
use alloc::vec::Vec;
use vize_l0::{Span, String};
use vize_l1::css::{
    StyleNodeKind,
    lang::{OriginalStyleStructure, StyleLanguage},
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

/// Read the real selected dialect's retained tree, never rewritten CSS.
pub fn lower_literal_preprocessor_style<'a>(
    style: OriginalStyleStructure<'_, 'a>,
) -> Result<EndScopedRuleProgram<'a>, LiteralStyleRefusal> {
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
    EndScopedRuleProgram::new(style.block(), runs).map_err(|issue| match issue {
        EndScopedRuleIssue::Selector(span) => LiteralStyleRefusal::Selector(span),
        EndScopedRuleIssue::Provenance(span) => LiteralStyleRefusal::Statement(span),
    })
}
