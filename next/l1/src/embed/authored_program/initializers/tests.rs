use super::*;
use alloc::{format, vec::Vec};
use oxc_span::SourceType;
use vize_shared_lib::{Allocator, SourceRoot};

#[test]
fn original_syntax_tags_keep_every_slot_and_the_exact_file_frame() {
    let script =
        r"; export let \u0061: string = 0x2a, yes: boolean = false; const {x} = value; invoke();";
    let source = format!("<!--帧🧪-->\r\n<script lang=ts>{script}</script>");
    let start = source.find(script).unwrap();
    let block = SourceRoot::new(&source)
        .unwrap()
        .block(&source[start..start + script.len()], start as u32)
        .unwrap();
    let arena = Allocator::new();
    for path in ["script.ts", "script.tsx"] {
        let grammar = SourceType::from_path(path).unwrap();
        let original = AuthoredProgram::parse(&arena, block, grammar);
        let syntax = LiteralInitializers::new(&original).unwrap();
        assert!(core::ptr::eq(syntax.original(), &original));
        assert!(core::ptr::eq(
            &syntax.original().parsed().program,
            &original.parsed().program
        ));
        assert_eq!(syntax.original().source_type(), grammar);
        assert!(core::ptr::eq(
            syntax.original().block().root_source(),
            source.as_str()
        ));
        assert!(core::ptr::eq(
            syntax.original().block().source(),
            block.source()
        ));
        assert_eq!(syntax.original().block().span(), block.span());
        let mut slots = Vec::new();
        syntax.visit(|slot| slots.push(slot));
        let [
            InitializerSlot::Literal(first),
            InitializerSlot::Literal(second),
            InitializerSlot::Outside(pattern),
            InitializerSlot::Outside(call),
        ] = slots.as_slice()
        else {
            panic!("both declarators and both unsupported slots in original order")
        };
        for (row, name, annotation, value, tags) in [
            (
                first,
                r"\u0061",
                "string",
                "0x2a",
                (PrimitiveSyntax::String, PrimitiveSyntax::Number),
            ),
            (
                second,
                "yes",
                "boolean",
                "false",
                (PrimitiveSyntax::Boolean, PrimitiveSyntax::Boolean),
            ),
        ] {
            assert_eq!(row.binding.slice(&source), name);
            assert_eq!(row.annotation.slice(&source), annotation);
            assert_eq!(row.initializer.slice(&source), value);
            assert_eq!((row.annotation_kind, row.literal_kind), tags);
            assert_eq!(row.kind, VariableDeclarationKind::Let);
            assert!(row.exported);
            for span in [row.binding, row.annotation, row.initializer] {
                assert!(block.start() <= span.start && span.end <= block.end());
            }
        }
        assert_eq!(pattern.slice(&source), "{x} = value");
        assert_eq!(call.slice(&source), "invoke();");
    }
}

#[test]
fn syntax_refusals_keep_grammar_parse_and_comment_precedence() {
    let arena = Allocator::new();
    for (source, grammar, error) in [
        (
            "/* @ts-ignore */ let broken: = ;",
            SourceType::mjs(),
            InitializerSyntaxError::Grammar,
        ),
        (
            "declare const x: number;",
            SourceType::d_ts(),
            InitializerSyntaxError::Grammar,
        ),
        (
            "/* @TS-NOCHECK */ let x: string = 1;",
            SourceType::ts(),
            InitializerSyntaxError::DiagnosticDirective,
        ),
    ] {
        let original = AuthoredProgram::parse(
            &arena,
            SourceRoot::new(source).unwrap().whole_block(),
            grammar,
        );
        assert_eq!(LiteralInitializers::new(&original).err(), Some(error));
    }
    let fatal = "let earlier: number = 1; type Broken =";
    let original = AuthoredProgram::parse(
        &arena,
        SourceRoot::new(fatal).unwrap().whole_block(),
        SourceType::ts(),
    );
    assert!(original.parsed().panicked);
    assert!(!original.parsed().diagnostics.is_empty());
    assert_eq!(
        LiteralInitializers::new(&original).err(),
        Some(InitializerSyntaxError::Parse(
            DeclarationSyntaxError::Panicked
        ))
    );

    let recovered = "let earlier: number = 1; function rest(...args,) {}";
    let original = AuthoredProgram::parse(
        &arena,
        SourceRoot::new(recovered).unwrap().whole_block(),
        SourceType::ts(),
    );
    assert!(!original.parsed().panicked);
    assert!(!original.parsed().diagnostics.is_empty());
    assert!(!original.parsed().program.body.is_empty());
    assert_eq!(
        LiteralInitializers::new(&original).err(),
        Some(InitializerSyntaxError::Parse(
            DeclarationSyntaxError::Recovered
        ))
    );

    let literal = "const text = '@ts-ignore';";
    let original = AuthoredProgram::parse(
        &arena,
        SourceRoot::new(literal).unwrap().whole_block(),
        SourceType::ts(),
    );
    let syntax = LiteralInitializers::new(&original).unwrap();
    let mut slots = Vec::new();
    syntax.visit(|slot| slots.push(slot));
    let [InitializerSlot::Outside(span)] = slots.as_slice() else {
        panic!("an unannotated literal remains outside")
    };
    assert_eq!(span.slice(literal), "text = '@ts-ignore'");
}
