//! Names for private types that a declaration file has to repeat.
//!
//! TypeScript writes a declaration file from names it can reach. A typedef
//! inside a function or a block is out of reach, so it spells the whole type
//! out, and Vue's instance types are not valid in that form. A module of a
//! project that writes declarations exports these types instead, under a name
//! that no other module and no author uses.

use std::ops::Range;

use oxc_ast::ast::{Program, Statement, TSTypeName, TSTypeReference};
use oxc_ast_visit::{Visit, walk};
use oxc_span::Span;
use vize_carton::{FxHashSet, cstr};

use super::super::super::tsx_syntax::rewrite::{Part, Splice};
use super::Collector;

struct References<'r, 'c> {
    private: FxHashSet<&'r str>,
    collector: &'r Collector<'c>,
    found: Vec<Span>,
}

impl<'a> Visit<'a> for References<'_, '_> {
    fn visit_ts_type_reference(&mut self, it: &TSTypeReference<'a>) {
        if let TSTypeName::IdentifierReference(name) = &it.type_name
            && self.private.contains(name.name.as_str())
            && !self.collector.is_authored(it.span)
        {
            self.found.push(name.span);
        }
        walk::walk_ts_type_reference(self, it);
    }
}

/// The edits that rename each private `T` of `program` to `__vize_T_<key>`.
pub(in super::super) fn export_private_types(
    code: &str,
    authored: Vec<Range<usize>>,
    program: &Program<'_>,
    key: u32,
) -> Vec<Splice> {
    let collector = Collector::new(code, authored, Vec::new());
    // `export type { T }` already gives `T` its public name.
    let exported = program
        .body
        .iter()
        .filter_map(|statement| match statement {
            Statement::ExportNamedDeclaration(export) => Some(&export.specifiers),
            _ => None,
        })
        .flatten()
        .map(|specifier| specifier.local.name())
        .collect::<Vec<_>>();
    let declared = program.body.iter().filter_map(|statement| match statement {
        Statement::TSTypeAliasDeclaration(alias) if !collector.is_authored(alias.span) => {
            Some(&alias.id).filter(|id| {
                !exported
                    .iter()
                    .any(|name| name.as_str() == id.name.as_str())
            })
        }
        _ => None,
    });
    let mut references = References {
        private: declared.clone().map(|id| id.name.as_str()).collect(),
        collector: &collector,
        found: declared.map(|id| id.span).collect(),
    };
    references.visit_program(program);
    let insert = |at: u32, text| Splice {
        old: at as usize..at as usize,
        parts: vec![Part::Text(text)],
    };
    references
        .found
        .iter()
        .flat_map(|name| {
            [
                insert(name.start, "__vize_".into()),
                insert(name.end, cstr!("_{key:08x}")),
            ]
        })
        .collect()
}
