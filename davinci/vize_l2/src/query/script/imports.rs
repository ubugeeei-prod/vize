//! Original import-statement selection and local syntactic declaration facts.
use super::{DeclarationExport, ScriptDeclaration, ScriptDeclarationKind, ScriptDeclarations};
use oxc_ast::ast::{BindingIdentifier, ImportDeclaration, ImportDeclarationSpecifier, Statement};
use oxc_span::GetSpan;
use vize_l0::Span;

/// One original import, including side-effect imports with no local names.
/// Local spans retain authored spelling; type-only status is syntactic and
/// does not claim how another module resolves a value import.
#[derive(Clone, Copy)]
pub struct ScriptImportStatement<'p, 'a> {
    declaration: &'p ImportDeclaration<'a>,
    start: u32,
    pub span: Span,
}

impl<'p, 'a> ScriptImportStatement<'p, 'a> {
    /// Borrow original local names without allocating a separate name list.
    pub fn names(self) -> impl Iterator<Item = ScriptDeclaration<'a>> + 'p {
        names(self.declaration).map(move |(id, type_only)| ScriptDeclaration {
            name: id.name.as_str(),
            span: Span::new(self.start + id.span.start, self.start + id.span.end),
            kind: ScriptDeclarationKind::Import { type_only },
            export: DeclarationExport::Local,
        })
    }

    pub fn visit_names(&self, visit: impl FnMut(ScriptDeclaration<'a>)) {
        self.names().for_each(visit);
    }
}

fn names<'p, 'a>(
    declaration: &'p ImportDeclaration<'a>,
) -> impl Iterator<Item = (&'p BindingIdentifier<'a>, bool)> + 'p {
    declaration
        .specifiers
        .iter()
        .flatten()
        .map(move |specifier| {
            let (id, type_only) = match specifier {
                ImportDeclarationSpecifier::ImportSpecifier(named) => {
                    (&named.local, named.import_kind.is_type())
                }
                ImportDeclarationSpecifier::ImportDefaultSpecifier(default) => {
                    (&default.local, false)
                }
                ImportDeclarationSpecifier::ImportNamespaceSpecifier(namespace) => {
                    (&namespace.local, false)
                }
            };
            (id, declaration.import_kind.is_type() || type_only)
        })
}

pub(super) fn visit_names<'a>(
    declaration: &ImportDeclaration<'a>,
    mut visit: impl FnMut(&BindingIdentifier<'a>, bool),
) {
    for (id, type_only) in names(declaration) {
        visit(id, type_only);
    }
}

impl<'p, 'a> ScriptDeclarations<'p, 'a> {
    /// Select one exact original top-level import by its complete authored span.
    /// No retained lookup table or source reparsing is required.
    #[inline]
    pub fn import_statement_at(&self, span: Span) -> Option<ScriptImportStatement<'p, 'a>> {
        let start = self.block().start();
        let relative = (span.start.checked_sub(start)?, span.end.checked_sub(start)?);
        let body = &self.original().parsed().program.body;
        let index = body
            .binary_search_by_key(&relative, |statement| {
                let span = statement.span();
                (span.start, span.end)
            })
            .ok()?;
        let Statement::ImportDeclaration(declaration) = body.get(index)? else {
            return None;
        };
        Some(ScriptImportStatement {
            declaration,
            start,
            span,
        })
    }

    /// Visit the exact original top-level import statements in source order.
    /// Each statement is certified by this query's complete original parse.
    pub fn visit_import_statements(&self, mut visit: impl FnMut(ScriptImportStatement<'_, 'a>)) {
        let start = self.block().start();
        for statement in &self.original().parsed().program.body {
            if let Statement::ImportDeclaration(declaration) = statement {
                visit(ScriptImportStatement {
                    declaration,
                    start,
                    span: Span::new(start + declaration.span.start, start + declaration.span.end),
                });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use oxc_span::SourceType;
    use vize_l0::{Allocator, SourceRoot};

    #[test]
    fn whitespace_fact_retains_original_custody_and_excludes_other_empty_bodies() {
        let arena = Allocator::new();
        for (source, whitespace) in [
            ("", true),
            (" \t\r\n\u{feff}\u{2028}", true),
            ("// comment\n", false),
            ("/* comment */", false),
            ("<!-- comment\n", false),
            ("'use strict';", false),
            ("#!/usr/bin/env node\n", false),
            (";", false),
            ("const value = 1;", false),
        ] {
            let block = SourceRoot::new(source).unwrap().block(source, 0).unwrap();
            let original = AuthoredProgram::parse(&arena, block, SourceType::ts());
            let query = ScriptDeclarations::new(&original).unwrap();
            let empty = query.whitespace_source();
            assert_eq!(empty.is_some(), whitespace, "{source}");
            if let Some(empty) = empty {
                assert!(core::ptr::eq(empty.source(), block.source()));
                assert_eq!(empty.span(), block.span());
            }
        }
    }
    use vize_l1::embed::authored_program::AuthoredProgram;

    #[test]
    fn statement_selections_keep_side_effects_raw_spellings_and_type_status() {
        let script = r"import 'side'; import Default, { type Kind, value as \u006cocal } from 'value'; import type * as Types from 'types';";
        let source = alloc::format!("<!--🌱-->\r\n<script lang='ts'>{script}</script>");
        let start = source.find(script).unwrap();
        let block = SourceRoot::new(&source)
            .unwrap()
            .block(&source[start..start + script.len()], start as u32)
            .unwrap();
        let arena = Allocator::new();
        let original = AuthoredProgram::parse(&arena, block, SourceType::ts());
        let query = ScriptDeclarations::new(&original).unwrap();
        let mut rows = alloc::vec::Vec::new();
        query.visit_import_statements(|statement| {
            let selected = query.import_statement_at(statement.span).unwrap();
            assert_eq!(
                selected.names().collect::<alloc::vec::Vec<_>>(),
                statement.names().collect::<alloc::vec::Vec<_>>()
            );
            assert!(
                query
                    .import_statement_at(Span::new(statement.span.start, statement.span.end - 1))
                    .is_none()
            );
            assert!(
                query
                    .import_statement_at(Span::new(statement.span.start + 1, statement.span.end))
                    .is_none()
            );
            let text = &source[statement.span.start as usize..statement.span.end as usize];
            let mut names = alloc::vec::Vec::new();
            statement.visit_names(|name| {
                names.push((
                    name.name,
                    &source[name.span.start as usize..name.span.end as usize],
                    name.kind,
                ))
            });
            rows.push((text, names));
        });
        use ScriptDeclarationKind::Import;
        assert_eq!(
            rows,
            [
                ("import 'side';", alloc::vec![]),
                (
                    r"import Default, { type Kind, value as \u006cocal } from 'value';",
                    alloc::vec![
                        ("Default", "Default", Import { type_only: false }),
                        ("Kind", "Kind", Import { type_only: true }),
                        ("local", r"\u006cocal", Import { type_only: false }),
                    ]
                ),
                (
                    "import type * as Types from 'types';",
                    alloc::vec![("Types", "Types", Import { type_only: true })]
                ),
            ]
        );
    }

    #[test]
    fn lookup_rejects_a_complete_non_import_statement_and_unrebased_spans() {
        let source = "prefix\nconst value = 0; import Name from 'source';";
        let script = source.strip_prefix("prefix\n").unwrap();
        let block = SourceRoot::new(source).unwrap().block(script, 7).unwrap();
        let arena = Allocator::new();
        let original = AuthoredProgram::parse(&arena, block, SourceType::ts());
        let query = ScriptDeclarations::new(&original).unwrap();
        assert!(query.import_statement_at(Span::new(7, 23)).is_none());
        let relative = original.parsed().program.body.last().unwrap().span();
        assert!(
            query
                .import_statement_at(Span::new(relative.start, relative.end))
                .is_none()
        );
        assert!(
            query
                .import_statement_at(Span::new(relative.start + 7, relative.end + 7))
                .is_some()
        );
    }
}
