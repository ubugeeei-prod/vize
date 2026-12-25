use super::*;
use alloc::{format, vec::Vec};
use oxc_ast::ast::BindingPattern;
use oxc_span::SourceType;
use vize_shared_lib::{Allocator, SourceRoot};

#[test]
fn original_owner_and_ordered_statement_frames_survive_each_file_grammar() {
    let base = "import Value, { value as alias } from './dep'; export const { key: [first,,...tail], ...rest } = input; export const {} = empty; export function run() { const hidden = first } export class Box {}";
    for (path, suffix, extra_names, extra_statements) in [
        ("script.js", "", &[][..], &[][..]),
        (
            "script.jsx",
            "const view = <Panel />;",
            &["view"][..],
            &["const view = <Panel />;"][..],
        ),
        (
            "script.ts",
            "type Props = { title: string };",
            &["Props"][..],
            &["type Props = { title: string };"][..],
        ),
        (
            "script.tsx",
            "type Props = { title: string }; const view = <Panel />;",
            &["Props", "view"][..],
            &["type Props = { title: string };", "const view = <Panel />;"][..],
        ),
    ] {
        let script = format!("{base} {suffix}");
        let source = format!("<!--帧🧪-->\r\n<script>{script}</script>");
        let start = source.find(&script).expect("the exact original script");
        let root = SourceRoot::new(&source).expect("a bounded original file");
        let block = root
            .block(&source[start..start + script.len()], start as u32)
            .expect("the original UTF8 frame");
        let arena = Allocator::new();
        let grammar = SourceType::from_path(path).expect("one supported file grammar");
        let original = AuthoredProgram::parse(&arena, block, grammar);
        let query = ScriptDeclarations::new(&original).expect("clean original syntax");
        assert!(core::ptr::eq(query.original(), &original));
        assert!(core::ptr::eq(
            &query.original().parsed().program,
            &original.parsed().program
        ));
        assert!(core::ptr::eq(query.block().root_source(), source.as_str()));
        assert!(core::ptr::eq(query.block().source(), block.source()));
        assert_eq!(query.block().span(), block.span());
        assert_eq!(query.original().source_type(), grammar);
        let mut names = Vec::new();
        query.visit(|row| {
            assert_eq!(row.span.slice(&source), row.name);
            names.push(row.name);
        });
        let mut expected = alloc::vec!["Value", "alias", "first", "tail", "rest", "run", "Box"];
        expected.extend(extra_names);
        assert_eq!(names, expected);
        let mut statements = Vec::new();
        let mut groups = Vec::new();
        query.visit_declaration_statements(|statement| {
            statements.push(statement.span.slice(&source));
            let mut names = Vec::new();
            statement.visit_names(|row| {
                assert!(
                    statement.span.start <= row.span.start && row.span.end <= statement.span.end
                );
                names.push(row.name);
            });
            groups.push(names);
        });
        let mut expected = alloc::vec![
            "export const { key: [first,,...tail], ...rest } = input;",
            "export const {} = empty;",
            "export function run() { const hidden = first }",
            "export class Box {}",
        ];
        expected.extend(extra_statements);
        assert_eq!(statements, expected);
        assert_eq!(groups[0], ["first", "tail", "rest"]);
        assert!(groups[1].is_empty());
        assert_eq!(groups[2], ["run"]);
        assert_eq!(groups[3], ["Box"]);
    }
}

#[test]
fn declaration_spelling_borrows_the_original_ast_while_ranges_keep_raw_bytes() {
    let script = r"const \u0061 = 1;";
    let source = format!("<!--🧪-->\r\n<script>{script}</script>");
    let start = source.find(script).expect("the original script");
    let root = SourceRoot::new(&source).expect("a bounded original file");
    let block = root
        .block(&source[start..start + script.len()], start as u32)
        .expect("the original frame");
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(&arena, block, SourceType::mjs());
    let Some(Statement::VariableDeclaration(variable)) = original.parsed().program.body.first()
    else {
        panic!("the original variable declaration")
    };
    let binding = &variable
        .declarations
        .first()
        .expect("the original declarator")
        .id;
    let BindingPattern::BindingIdentifier(identifier) = binding else {
        panic!("the original binding identifier")
    };
    let mut count = 0;
    ScriptDeclarations::new(&original)
        .expect("clean original syntax")
        .visit(|row| {
            assert!(core::ptr::eq(row.name, identifier.name.as_str()));
            assert_eq!(row.name, "a");
            assert_eq!(row.span.slice(&source), r"\u0061");
            assert_eq!(
                row.span,
                Span::new(
                    block.start() + identifier.span.start,
                    block.start() + identifier.span.end
                )
            );
            assert_eq!(
                row.kind,
                ScriptDeclarationKind::Variable(VariableDeclarationKind::Const)
            );
            assert_eq!(row.export, DeclarationExport::Local);
            count += 1;
        });
    assert_eq!(count, 1);
}

#[test]
fn fatal_and_recovered_original_syntax_never_publish_earlier_names() {
    // A contextual keyword without a following binding is an expression,
    // rather than a malformed type-alias declaration.
    let source = "interface Earlier { value: string } type";
    let arena = Allocator::new();
    let root = SourceRoot::new(source).expect("a bounded original script");
    let original = AuthoredProgram::parse(&arena, root.whole_block(), SourceType::ts());
    assert!(!original.parsed().panicked);
    assert!(original.parsed().diagnostics.is_empty());
    let mut names = Vec::new();
    ScriptDeclarations::new(&original)
        .expect("a contextual identifier keeps its clean original parse")
        .visit(|row| names.push(row.name));
    assert_eq!(names, ["Earlier"]);
    for (script, panicked, expected) in [
        (
            "interface Earlier { value: string } type Broken =",
            true,
            DeclarationSyntaxError::Panicked,
        ),
        (
            "interface Earlier { value: string } function f(...items: unknown[],) {}",
            false,
            DeclarationSyntaxError::Recovered,
        ),
    ] {
        let arena = Allocator::new();
        let root = SourceRoot::new(script).expect("a bounded original script");
        let original = AuthoredProgram::parse(&arena, root.whole_block(), SourceType::ts());
        assert_eq!(original.parsed().panicked, panicked);
        assert!(!original.parsed().diagnostics.is_empty());
        if !panicked {
            assert!(original.parsed().program.body.iter().any(|statement| matches!(statement, Statement::TSInterfaceDeclaration(interface) if interface.id.name == "Earlier")));
        }
        assert!(matches!(ScriptDeclarations::new(&original), Err(error) if error == expected));
        assert!(core::ptr::eq(original.block().source(), script));
    }
}
