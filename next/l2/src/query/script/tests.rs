use super::*;
use alloc::format;
use oxc_ast::ast::VariableDeclarationKind;
use oxc_span::SourceType;
use vize_ir_l1::embed::authored_program::AuthoredProgram;
use vize_shared_lib::{Allocator, SourceRoot};

#[test]
fn public_query_types_are_the_original_l1_views() {
    use vize_ir_l1::embed::authored_program::declarations as original;
    fn old_path<'p, 'a>(query: original::ScriptDeclarations<'p, 'a>) -> ScriptDeclarations<'p, 'a> {
        query
    }
    fn old_statement<'p, 'a>(
        statement: original::DeclarationStatement<'p, 'a>,
    ) -> DeclarationStatement<'p, 'a> {
        statement
    }
    let source = "export const value = 1;";
    let arena = Allocator::new();
    let root = SourceRoot::new(source).unwrap();
    let syntax = AuthoredProgram::parse(&arena, root.whole_block(), SourceType::ts());
    let query = old_path(original::ScriptDeclarations::new(&syntax).unwrap());
    assert!(core::ptr::eq(query.original(), &syntax));
    query.visit(|row| {
        let old: ScriptDeclaration<'_> = row;
        let _: original::ScriptDeclarationKind = old.kind;
        let _: original::DeclarationExport = old.export;
        assert_eq!(old.name, "value");
    });
    query.visit_declaration_statements(|statement| {
        assert_eq!(old_statement(statement).span.slice(source), source);
    });
}

#[test]
fn ordered_direct_names_keep_forms_raw_spans_and_declaration_merging() {
    let script = r#"import Default, { type Spec as T, value as v } from 'm';
import type * as N from 'types';
export const { [v]: [first = Default, , ...tail], ...rest } = object;
const \u0061 = 1;
export function fn() { const local = 1; }
export class Cls { field = first }
enum Mode { A }
export enum Mode { B }
type A = string; interface I {}
namespace NS { export const inner = 1; }
import Alias = require('m');
export default function DefaultFn() {}
export * from 'other'; export { v as exported };
"#;
    let source = format!("<!--🧪-->\r\n<script lang='ts'>{script}</script>");
    let offset = source.find(script).unwrap();
    let arena = Allocator::new();
    let root = SourceRoot::new(&source).unwrap();
    let block = root
        .block(&source[offset..offset + script.len()], offset as u32)
        .unwrap();
    let original = AuthoredProgram::parse(&arena, block, SourceType::ts());
    let model = ScriptDeclarations::new(&original).unwrap();
    use DeclarationExport::{Default, Local, Named};
    use ScriptDeclarationKind::*;
    let variable = Variable(VariableDeclarationKind::Const);
    let mut expected = [
        ("Default", "Default", Import { type_only: false }, Local),
        ("T", "T", Import { type_only: true }, Local),
        ("v", "v", Import { type_only: false }, Local),
        ("N", "N", Import { type_only: true }, Local),
        ("first", "first", variable, Named),
        ("tail", "tail", variable, Named),
        ("rest", "rest", variable, Named),
        ("a", r"\u0061", variable, Local),
        ("fn", "fn", Function, Named),
        ("Cls", "Cls", Class, Named),
        ("Mode", "Mode", Enum, Local),
        ("Mode", "Mode", Enum, Named),
        ("A", "A", TypeAlias, Local),
        ("I", "I", Interface, Local),
        ("NS", "NS", Namespace, Local),
        ("Alias", "Alias", ImportEquals { type_only: false }, Local),
        ("DefaultFn", "DefaultFn", Function, Default),
    ]
    .into_iter();
    model.visit(|row| {
        assert_eq!(
            Some((row.name, row.span.slice(&source), row.kind, row.export)),
            expected.next()
        );
    });
    assert_eq!(expected.next(), None);
}

#[test]
fn parser_recovery_cannot_publish_an_earlier_declaration() {
    let arena = Allocator::new();
    for source in [
        "const earlier=1;const broken=",
        "const x=1; const x=2; export { missing };",
    ] {
        let input = AuthoredProgram::parse(
            &arena,
            SourceRoot::new(source).unwrap().whole_block(),
            SourceType::mjs(),
        );
        let parsed = input.parsed();
        if parsed.panicked || !parsed.diagnostics.is_empty() {
            assert!(ScriptDeclarations::new(&input).is_err());
        } else {
            // Scope diagnostics are a separate semantic demand. The recovered
            // syntax policy uses exactly the original parser diagnostics.
            let mut count = 0;
            ScriptDeclarations::new(&input)
                .unwrap()
                .visit(|_| count += 1);
            assert_eq!(count, 2);
        }
    }
    let empty = AuthoredProgram::parse(
        &arena,
        SourceRoot::new("").unwrap().whole_block(),
        SourceType::mjs(),
    );
    ScriptDeclarations::new(&empty)
        .unwrap()
        .visit(|_| panic!("empty Program"));
}
