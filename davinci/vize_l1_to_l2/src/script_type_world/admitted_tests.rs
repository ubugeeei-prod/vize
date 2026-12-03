use super::OriginalTypeDeclarations;
use alloc::{format, string::String};
use vize_l0::{Allocator, SourceRoot};
use vize_l1::embed::{
    Embed, EmbedSource, Grammar, Lang, Shape,
    authored_program::{AuthoredProgram, declarations::AdmittedDeclarationError},
    syntax::{ProgramOptions, parse_once, parse_program_once},
};

#[test]
fn admitted_original_type_facts_keep_the_actual_program_profiles_frame_and_whole_rows() {
    let body = "import type { Base } from './types'; export { Base as Forward }; export interface Props<T extends string = 'x'> { title: T } type Events = { save: [id: number] } type Remote = import('./remote').Props<string>";
    let source = format!("<!--帧🧪-->\r\n<script setup lang='ts'>{body}</script>");
    let start = source.find(body).unwrap();
    let arena = Allocator::new();
    let block = SourceRoot::new(&source)
        .unwrap()
        .block(&source[start..start + body.len()], start as u32)
        .unwrap();
    let syntax = parse_program_once(
        &arena,
        EmbedSource::authored(&source, block.span()).unwrap(),
        ProgramOptions::module(Lang::Ts),
    );
    let program = syntax.program().unwrap() as *const _;
    let actual = OriginalTypeDeclarations::observe_admitted(&syntax, block).unwrap();
    assert_eq!(syntax.program().unwrap() as *const _, program);
    assert_eq!(actual.requested_profile(), syntax.source_type());
    assert_eq!(
        actual.resolved_profile(),
        syntax.program().unwrap().source_type
    );
    assert_eq!(actual.block_span(), block.span());
    let separate = AuthoredProgram::parse(&arena, block, syntax.source_type());
    let expected = OriginalTypeDeclarations::observe(&separate).unwrap();
    assert_eq!(actual.declarations(), expected.declarations());
    assert_eq!(actual.scope_bindings(), expected.scope_bindings());
    assert_eq!(actual.scope_issues(), expected.scope_issues());
    let actual_rows = actual.compatibility_rows();
    let expected_rows = expected.compatibility_rows();
    assert_eq!(actual_rows.declarations, expected_rows.declarations);
    assert_eq!(
        actual_rows.unsupported_declarations,
        expected_rows.unsupported_declarations
    );
    assert_eq!(
        actual_rows.unsupported_contracts,
        expected_rows.unsupported_contracts
    );
    assert_eq!(actual_rows.imports, expected_rows.imports);
    assert_eq!(actual_rows.exports, expected_rows.exports);
    assert_eq!(actual_rows.star_exports, expected_rows.star_exports);
    assert_eq!(actual_rows.direct_imports, expected_rows.direct_imports);
    assert_eq!(actual_rows.complete, expected_rows.complete);
    assert_eq!(actual.needed_imports(), expected.needed_imports());
    assert_eq!(
        actual.text(actual.declarations()[0].body.span),
        Some("{ title: T }")
    );
    let props = actual
        .local_properties(&actual.query(0).unwrap(), "root")
        .unwrap();
    assert!(props.complete);
    assert_eq!(props.properties[0].name, "title");
    assert_eq!(props.properties[0].prop_type.as_deref(), Some("T"));
}

#[test]
fn equal_bytes_from_a_different_original_root_cannot_supply_an_admitted_type_frame() {
    let first = String::from("type Props = { value: string }");
    let second = first.clone();
    assert!(!core::ptr::eq(first.as_str(), second.as_str()));
    let arena = Allocator::new();
    let original = SourceRoot::new(&first).unwrap().whole_block();
    let foreign = SourceRoot::new(&second).unwrap().whole_block();
    let syntax = parse_program_once(
        &arena,
        EmbedSource::authored(&first, original.span()).unwrap(),
        ProgramOptions::module(Lang::Ts),
    );
    assert_eq!(
        OriginalTypeDeclarations::observe_admitted(&syntax, foreign).err(),
        Some(AdmittedDeclarationError::ForeignSource)
    );
    assert!(OriginalTypeDeclarations::observe_admitted(&syntax, original).is_ok());
}

#[test]
fn a_real_expression_owner_cannot_be_replaced_with_an_authored_program_type_wrapper() {
    let source = "value";
    let arena = Allocator::new();
    let block = SourceRoot::new(source).unwrap().whole_block();
    let syntax = parse_once(
        &arena,
        Embed {
            grammar: Grammar {
                shape: Shape::Expr,
                lang: Lang::Ts,
            },
            source: EmbedSource::authored(source, block.span()).unwrap(),
        },
    );
    assert_eq!(
        OriginalTypeDeclarations::observe_admitted(&syntax, block).err(),
        Some(AdmittedDeclarationError::NotProgram)
    );
}

#[test]
fn original_type_observation_does_not_promote_a_refused_semantic_file() {
    use crate::native_file::lower_sfc_native;
    use vize_l0::config::{VueDialect, VueVersion};
    use vize_l1::{container::vue::DescriptorOptions, markup::SurfaceParseOptions};
    let source = "<script setup lang='ts'>interface Props { value: string } const state = ref([]);</script><template><div /></template>";
    let arena = Allocator::new();
    let observed = lower_sfc_native(
        &arena,
        source,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    );
    assert!(observed.admitted().is_none());
    let selected = observed.l1ir().admitted().unwrap().setup().unwrap();
    let script = observed
        .scripts()
        .iter()
        .find(|script| script.container_index() == selected.container_index())
        .unwrap();
    let syntax = script.syntax().unwrap();
    let facts = OriginalTypeDeclarations::observe_admitted(syntax, selected.block()).unwrap();
    let props = facts
        .local_properties(&facts.query(0).unwrap(), "root")
        .unwrap();
    assert!(props.complete);
    assert_eq!(props.properties[0].name, "value");
    assert!(observed.admitted().is_none());
    assert!(script.unit().is_none());
}
