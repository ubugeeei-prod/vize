//! Authored comments that keep their meaning only in another place.

use std::ops::Range;

use oxc_ast::ast::{PropertyKey, Statement, TSSignature, TSType, TSTypeLiteral};
use oxc_span::GetSpan;
use oxc_syntax::identifier::is_identifier_name;
use vize_carton::String as CompactString;

use super::super::super::tsx_syntax::rewrite::Part;
use super::{Collector, range};
use crate::batch::import_rewriter::import_tag_literal;

const IMPORT: &str = "@import";

impl Collector<'_> {
    /// Script setup code runs inside a generated function, and TypeScript
    /// accepts an `@import` tag only at module scope.
    pub(super) fn hoist_imports(&mut self, body: &[Statement<'_>]) {
        let Some(first) = body.first().filter(|_| self.code.contains(IMPORT)) else {
            return;
        };
        let mut parts = Vec::new();
        for comment in self.comments.clone() {
            let inside = body.iter().map(GetSpan::span).any(|span| {
                !self.is_authored(span)
                    && span.start as usize <= comment.start
                    && comment.end <= span.end as usize
            });
            if !inside {
                continue;
            }
            for tag in import_tags(self.code, &comment) {
                parts.push(Part::text("/** "));
                parts.push(Part::Tag(tag.clone()));
                parts.push(Part::text(" */ void 0;\n"));
                self.replace(tag.start as u32, tag.end as u32, Vec::new());
            }
        }
        if !parts.is_empty() {
            self.insert(first.span().start, parts);
        }
    }

    /// `@property` tags for an object type with documented members: a comment
    /// cannot hold the comments of an inline type. `None` leaves them out.
    pub(super) fn documented_properties(&self, annotation: &TSType<'_>) -> Option<Vec<Part>> {
        let TSType::TSTypeLiteral(literal) = annotation else {
            return None;
        };
        let docs = self.member_docs(literal);
        if docs.iter().all(Option::is_none) {
            return None;
        }
        let mut parts = Vec::new();
        for (member, doc) in literal.members.iter().zip(docs) {
            let TSSignature::TSPropertySignature(property) = member else {
                return None;
            };
            let name = match &property.key {
                PropertyKey::StaticIdentifier(name) => name.span,
                PropertyKey::StringLiteral(name) if is_identifier_name(&name.value) => {
                    name.span.shrink(1)
                }
                _ => return None,
            };
            if property.computed || property.readonly {
                return None;
            }
            let value = property.type_annotation.as_deref()?.type_annotation.span();
            parts.push(Part::text("\n * @property {"));
            parts.push(Part::Type(range(value)));
            parts.push(Part::text(if property.optional { "} [" } else { "} " }));
            parts.push(Part::Type(range(name)));
            parts.push(Part::text(if property.optional { "] " } else { " " }));
            parts.push(Part::Text(doc.unwrap_or_default()));
        }
        Some(parts)
    }

    /// The description before each member, without its own tags.
    fn member_docs(&self, literal: &TSTypeLiteral<'_>) -> Vec<Option<CompactString>> {
        let mut from = literal.span.start as usize;
        literal
            .members
            .iter()
            .map(|member| {
                let to = member.span().start as usize;
                let before = self.comments.partition_point(|comment| comment.end <= to);
                let doc = before
                    .checked_sub(1)
                    .and_then(|last| self.comments.get(last))
                    .filter(|comment| from <= comment.start)
                    .and_then(|comment| self.code.get(comment.clone()))
                    .and_then(|text| text.strip_prefix("/**")?.strip_suffix("*/"));
                from = member.span().end as usize;
                let mut description = CompactString::default();
                for line in doc?
                    .lines()
                    .map(|line| line.trim().trim_start_matches('*').trim())
                    .take_while(|line| !line.starts_with('@'))
                    .filter(|line| !line.is_empty())
                {
                    if !description.is_empty() {
                        description.push_str("\n * ");
                    }
                    description.push_str(line);
                }
                (!description.is_empty()).then_some(description)
            })
            .collect()
    }
}

/// The `@import` tags of one JSDoc comment, each up to the next tag.
fn import_tags(code: &str, comment: &Range<usize>) -> Vec<Range<usize>> {
    let Some(text) = code
        .get(comment.clone())
        .filter(|text| text.starts_with("/**"))
        .and_then(|text| text.strip_suffix("*/"))
    else {
        return Vec::new();
    };
    // Like TypeScript, a tag starts its line or follows a space. The `@` of a
    // scoped package follows a quote.
    let starts_tag = |at: usize| {
        text.get(..at).is_some_and(|before| {
            let line = before.rsplit('\n').next().unwrap_or_default();
            line.trim_start_matches(['/', '*', ' ', '\t']).is_empty()
                || line.ends_with([' ', '\t'])
                    && text
                        .get(at + 1..)
                        .is_some_and(|rest| !rest.starts_with(char::is_whitespace))
        })
    };
    let mut tags = Vec::new();
    let mut literal_end = 0;
    for (at, _) in text.match_indices('@') {
        // An `@` inside a module specifier belongs to its name.
        if at < literal_end || !starts_tag(at) {
            continue;
        }
        tags.push(at);
        if text.get(at..).is_some_and(|tag| tag.starts_with(IMPORT))
            && let Some(literal) = import_tag_literal(text, at + IMPORT.len())
        {
            literal_end = literal.end;
        }
    }
    tags.iter()
        .enumerate()
        .filter_map(|(index, &start)| {
            let end = tags.get(index + 1).copied().unwrap_or(text.len());
            let tag = text.get(start..end)?;
            let rest = tag.strip_prefix(IMPORT)?;
            if !rest.starts_with([' ', '\t', '\r', '\n', '{', '*']) {
                return None;
            }
            let tag = tag.trim_end_matches(['*', ' ', '\t', '\r', '\n']);
            Some(comment.start + start..comment.start + start + tag.len())
        })
        .collect()
}
