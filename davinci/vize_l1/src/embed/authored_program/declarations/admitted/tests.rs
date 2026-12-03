use super::{AdmittedDeclarationError as Error, AdmittedScriptDeclarations};
use crate::embed::syntax::{
    EmbedHole, ProgramGoal, ProgramOptions, parse_once, parse_program_once,
};
use crate::embed::{Embed, EmbedSource, Grammar, Lang, Shape, prepare_attribute_value};
use vize_l0::{Allocator, SourceRoot, cstr};

#[test]
fn actual_program_comments_names_and_statement_order_keep_the_same_owner() {
    let script = "import {ref as makeRef} from 'vue';\r\n/** @type {import('vue').Ref<never[]>} */ const rows=makeRef([]); const {key:[first,...tail]}=source; var same=0; var same=1; function fn(){const nested=0;} export class View {} export {rows as exposed};";
    let source = cstr!("<!--🧪-->\r\n<script setup>{script}</script>");
    let at = source.find(script).unwrap();
    let block = SourceRoot::new(&source)
        .unwrap()
        .block(
            source
                .get(at..at + script.len())
                .expect("admitted declaration fixture must retain exact UTF-8 script boundaries"),
            at as u32,
        )
        .unwrap();
    let arena = Allocator::default();
    let original = parse_program_once(
        &arena,
        EmbedSource::authored(&source, block.span()).unwrap(),
        ProgramOptions::module(Lang::Js),
    );
    let view = AdmittedScriptDeclarations::new(&original, block).unwrap();
    assert!(core::ptr::eq(view.original(), &original));
    assert!(core::ptr::eq(view.program(), original.program().unwrap()));
    assert!(core::ptr::eq(view.block().root_source(), source.as_str()));
    assert_eq!(view.original().comments().count(), 1);
    assert_eq!(view.original().diagnostics().count(), 0);
    let mut names = [
        "makeRef", "rows", "first", "tail", "same", "same", "fn", "View",
    ]
    .into_iter();
    let mut statements = view.program().body.iter();
    view.visit_with_statements(
        |row| {
            assert_eq!(Some(row.name), names.next());
            assert_eq!(row.span.slice(&source), row.name);
        },
        |statement| assert!(core::ptr::eq(statement, statements.next().unwrap())),
    );
    assert_eq!(names.next(), None);
    assert!(statements.next().is_none());
    assert_eq!(view.program().body.len(), 8);
}

#[test]
fn declaration_transport_preserves_each_actual_compiler_profile() {
    let source = "const rows = [];";
    let block = SourceRoot::new(source).unwrap().whole_block();
    let arena = Allocator::default();
    for lang in [Lang::Js, Lang::Ts] {
        for jsx in [false, true] {
            for goal in [ProgramGoal::Module, ProgramGoal::Script] {
                let options = ProgramOptions { lang, jsx, goal };
                let original = parse_program_once(
                    &arena,
                    EmbedSource::authored(source, block.span()).unwrap(),
                    options,
                );
                let view = AdmittedScriptDeclarations::new(&original, block).unwrap();
                assert_eq!(view.original().source_type(), options.source_type());
                let mut names = ["rows"].into_iter();
                view.visit(|row| assert_eq!(Some(row.name), names.next()));
                assert_eq!(names.next(), None);
            }
        }
    }
}

#[test]
fn equal_text_from_a_foreign_root_cannot_mint_original_admission() {
    let source = "<script setup>/** @type {never[]} */ const rows=[];</script>";
    let copied: vize_l0::String = source.into();
    let body = source
        .strip_prefix("<script setup>")
        .unwrap()
        .strip_suffix("</script>")
        .unwrap();
    let block = SourceRoot::new(source).unwrap().block(body, 14).unwrap();
    let other_body = copied
        .strip_prefix("<script setup>")
        .unwrap()
        .strip_suffix("</script>")
        .unwrap();
    let foreign = SourceRoot::new(&copied)
        .unwrap()
        .block(other_body, 14)
        .unwrap();
    assert_eq!(block, foreign);
    let arena = Allocator::default();
    let original = parse_program_once(
        &arena,
        EmbedSource::authored(source, block.span()).unwrap(),
        ProgramOptions::module(Lang::Js),
    );
    assert_eq!(
        AdmittedScriptDeclarations::new(&original, foreign).err(),
        Some(Error::ForeignSource)
    );
    assert!(AdmittedScriptDeclarations::new(&original, block).is_ok());
}

#[test]
fn decoded_attribute_programs_cannot_stand_in_for_verbatim_script_bytes() {
    let source = "const rows = &#91;&#93;;";
    let block = SourceRoot::new(source).unwrap().whole_block();
    let arena = Allocator::default();
    let decoded = prepare_attribute_value(&arena, source, block.span()).unwrap();
    assert_eq!(decoded.text(), "const rows = [];");
    let original = parse_program_once(&arena, decoded, ProgramOptions::module(Lang::Js));
    assert!(original.admitted_program().is_some());
    assert_eq!(
        AdmittedScriptDeclarations::new(&original, block).err(),
        Some(Error::DecodedSource)
    );
}

#[test]
fn an_expression_wrapper_cannot_supply_a_whole_script_program() {
    let source = "rows";
    let block = SourceRoot::new(source).unwrap().whole_block();
    let arena = Allocator::default();
    let original = parse_once(
        &arena,
        Embed {
            source: EmbedSource::authored(source, block.span()).unwrap(),
            grammar: Grammar {
                shape: Shape::Expr,
                lang: Lang::Js,
            },
        },
    );
    assert_eq!(
        AdmittedScriptDeclarations::new(&original, block).err(),
        Some(Error::NotProgram)
    );
    assert!(original.expression().is_some());
}

#[test]
fn recovered_native_observations_remain_visible_without_declaration_admission() {
    let source = "/* retained */ const earlier=1; const value=/x/uv;";
    let block = SourceRoot::new(source).unwrap().whole_block();
    let arena = Allocator::default();
    let original = parse_program_once(
        &arena,
        EmbedSource::authored(source, block.span()).unwrap(),
        ProgramOptions::module(Lang::Js),
    );
    assert_eq!(
        AdmittedScriptDeclarations::new(&original, block).err(),
        Some(Error::Hole(EmbedHole::Syntax))
    );
    assert_eq!(original.comments().count(), 1);
    assert_eq!(original.diagnostics().count(), 1);
    assert!(core::ptr::eq(original.source().text(), source));
}

#[test]
fn original_flow_refusal_cannot_be_promoted_to_plain_javascript() {
    let source = "/* @flow */ const value: string='value';";
    let block = SourceRoot::new(source).unwrap().whole_block();
    let arena = Allocator::default();
    let original = parse_program_once(
        &arena,
        EmbedSource::authored(source, block.span()).unwrap(),
        ProgramOptions::module(Lang::Js),
    );
    assert_eq!(
        AdmittedScriptDeclarations::new(&original, block).err(),
        Some(Error::Hole(EmbedHole::UnsupportedFlow))
    );
    assert_eq!(original.hole(), Some(EmbedHole::UnsupportedFlow));
    assert_eq!(original.diagnostics().count(), 1);
}
