use super::{OriginalTypeDeclarations, OriginalTypeQueryError};
use alloc::{format, vec::Vec};
use oxc_span::SourceType;
use vize_l0::{Allocator, SourceRoot};
use vize_l1::embed::authored_program::{AuthoredProgram, declarations::DeclarationSyntaxError};
use vize_l2::analysis::type_contracts::{
    TypeDeclarationExport, TypeDeclarationSyntaxKind, TypeExpressionKind, TypeMemberKind,
    TypeMethodKind,
};

#[test]
fn original_declarations_keep_ordered_raw_ranges_profiles_and_generic_binders() {
    let body = "export interface \\u0050rops<T extends string = string> extends Partial<Base<T>> { title?: T }\ntype Local = Props & import('./lib').Named;\nexport default interface Public { event: [] }";
    for profile in [SourceType::ts(), SourceType::tsx()] {
        let text = format!("<!--帧🧪-->\r\n<script>{body}</script>");
        let start = text.find(body).unwrap();
        let arena = Allocator::new();
        let root = SourceRoot::new(&text).unwrap();
        let original = AuthoredProgram::parse(
            &arena,
            root.block(&text[start..start + body.len()], start as u32)
                .unwrap(),
            profile,
        );
        let observed = OriginalTypeDeclarations::observe(&original).unwrap();
        assert_eq!(observed.requested_profile(), profile);
        assert_eq!(observed.block_span(), original.block().span());
        assert_eq!(observed.text(observed.block_span()), Some(body));
        let rows = observed.declarations();
        assert_eq!(
            rows.iter()
                .map(|row| (row.name.as_str(), row.kind, row.export))
                .collect::<Vec<_>>(),
            [
                (
                    "Props",
                    TypeDeclarationSyntaxKind::Interface,
                    TypeDeclarationExport::Named
                ),
                (
                    "Local",
                    TypeDeclarationSyntaxKind::Alias,
                    TypeDeclarationExport::Local
                ),
                (
                    "Public",
                    TypeDeclarationSyntaxKind::Interface,
                    TypeDeclarationExport::Default
                ),
            ]
        );
        assert_eq!(observed.text(rows[0].name_span), Some("\\u0050rops"));
        let binders = rows[0].parameters.as_ref().unwrap();
        assert_eq!(
            observed.text(binders.span),
            Some("<T extends string = string>")
        );
        assert_eq!(
            binders
                .names
                .iter()
                .map(|name| name.as_str())
                .collect::<Vec<_>>(),
            ["T"]
        );
        assert_eq!(
            observed.text(rows[0].extends[0].span),
            Some("Partial<Base<T>>")
        );
        assert_eq!(observed.text(rows[0].body.span), Some("{ title?: T }"));
        assert_eq!(
            observed.text(rows[1].body.span),
            Some("Props & import('./lib').Named")
        );
        assert_eq!(
            observed.text(rows[2].span),
            Some("interface Public { event: [] }")
        );
    }
}

#[test]
fn original_member_facts_preserve_distinct_property_and_event_key_policies() {
    let source = "interface Contract { 1e21?: string; ['cooked']: number; normal: boolean; footer(): unknown; get value(): string; set value(v: string); (e: 'save' | 'update'): void; [key: string]: unknown }";
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(
        &arena,
        SourceRoot::new(source).unwrap().whole_block(),
        SourceType::ts(),
    );
    let observed = OriginalTypeDeclarations::observe(&original).unwrap();
    let TypeExpressionKind::Members(members) = &observed.declarations()[0].body.kind else {
        panic!("expected original member sequence");
    };
    assert_eq!(members.len(), 8);
    let properties = members
        .iter()
        .map(|member| match &member.kind {
            TypeMemberKind::Property {
                property_key,
                event_key,
                optional,
                annotation,
            } => (
                property_key.as_deref(),
                event_key.as_deref(),
                *optional,
                annotation.and_then(|span| observed.text(span)),
            ),
            _ => (None, None, false, None),
        })
        .collect::<Vec<_>>();
    assert_eq!(
        properties,
        [
            (Some("1e+21"), None, true, Some("string")),
            (Some("cooked"), None, false, Some("number")),
            (Some("normal"), Some("normal"), false, Some("boolean")),
            (None, None, false, None),
            (None, None, false, None),
            (None, None, false, None),
            (None, None, false, None),
            (None, None, false, None),
        ]
    );
    assert!(matches!(
        members[3].kind,
        TypeMemberKind::Method {
            kind: TypeMethodKind::Method,
            ..
        }
    ));
    assert!(matches!(
        members[4].kind,
        TypeMemberKind::Method {
            kind: TypeMethodKind::Getter,
            ..
        }
    ));
    assert!(matches!(
        members[5].kind,
        TypeMemberKind::Method {
            kind: TypeMethodKind::Setter,
            ..
        }
    ));
    let TypeMemberKind::Call(call) = &members[6].kind else {
        panic!("expected call signature")
    };
    assert!(!call.has_this);
    assert!(call.first_parameter.as_ref().unwrap().identifier);
    let annotation = call
        .first_parameter
        .as_ref()
        .unwrap()
        .annotation
        .as_ref()
        .unwrap();
    assert_eq!(observed.text(annotation.span), Some("'save' | 'update'"));
    assert!(matches!(members[7].kind, TypeMemberKind::Unsupported));
    assert_eq!(
        observed.text(members[7].span),
        Some("[key: string]: unknown")
    );
}

#[test]
fn unsupported_syntax_is_retained_and_duplicate_declarations_are_not_deduplicated() {
    let source = "interface Props { a: string } interface Props { b: number } type Mapped = { [K in keyof X]: X[K] }; type Conditional<T> = T extends string ? A : B";
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(
        &arena,
        SourceRoot::new(source).unwrap().whole_block(),
        SourceType::ts(),
    );
    let observed = OriginalTypeDeclarations::observe(&original).unwrap();
    let rows = observed.declarations();
    assert_eq!(
        rows.iter().map(|row| row.name.as_str()).collect::<Vec<_>>(),
        ["Props", "Props", "Mapped", "Conditional"]
    );
    assert_eq!(
        observed.text(rows[0].span),
        Some("interface Props { a: string }")
    );
    assert_eq!(
        observed.text(rows[1].span),
        Some("interface Props { b: number }")
    );
    assert!(matches!(rows[2].body.kind, TypeExpressionKind::Unsupported));
    assert!(matches!(rows[3].body.kind, TypeExpressionKind::Unsupported));
    assert_eq!(
        observed.text(rows[2].body.span),
        Some("{ [K in keyof X]: X[K] }")
    );
    assert_eq!(
        observed.text(rows[3].body.span),
        Some("T extends string ? A : B")
    );
}

#[test]
fn recovered_program_cannot_publish_even_an_earlier_valid_contract() {
    let source = "interface Valid { name: string }; type Broken =";
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(
        &arena,
        SourceRoot::new(source).unwrap().whole_block(),
        SourceType::ts(),
    );
    assert!(!original.parsed().diagnostics.is_empty());
    assert!(original.parsed().panicked);
    assert!(original.parsed().program.body.is_empty());
    assert!(matches!(
        OriginalTypeDeclarations::observe(&original),
        Err(DeclarationSyntaxError::Panicked)
    ));
    assert_eq!(original.parsed().program.source_text, source);

    let source = "interface Valid { name: string }; function broken(...args,) {}";
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(
        &arena,
        SourceRoot::new(source).unwrap().whole_block(),
        SourceType::ts(),
    );
    assert!(!original.parsed().panicked);
    assert!(!original.parsed().diagnostics.is_empty());
    assert!(matches!(
        original.parsed().program.body.first(),
        Some(oxc_ast::ast::Statement::TSInterfaceDeclaration(declaration))
            if declaration.id.name.as_str() == "Valid"
    ));
    assert!(matches!(
        OriginalTypeDeclarations::observe(&original),
        Err(DeclarationSyntaxError::Recovered)
    ));
    assert_eq!(original.parsed().program.source_text, source);
}

#[test]
fn opaque_queries_reject_a_different_owner_even_for_the_same_original_program() {
    let source = "type Props = { title: string }";
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(
        &arena,
        SourceRoot::new(source).unwrap().whole_block(),
        SourceType::ts(),
    );
    let first = OriginalTypeDeclarations::observe(&original).unwrap();
    let second = OriginalTypeDeclarations::observe(&original).unwrap();
    let query = first.query(0).unwrap();
    assert_eq!(
        first.text(first.expression(&query).unwrap().span),
        Some("{ title: string }")
    );
    assert_eq!(
        second.expression(&query),
        Err(OriginalTypeQueryError::ForeignOwner)
    );
    assert!(first.query(1).is_none());
}

#[test]
fn original_import_arguments_and_attributes_remain_observable_without_completeness_authority() {
    let source = "type Imported = import('./lib', { with: { 'resolution-mode': 'import' } }).Props<{ title: string }>";
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(
        &arena,
        SourceRoot::new(source).unwrap().whole_block(),
        SourceType::ts(),
    );
    let observed = OriginalTypeDeclarations::observe(&original).unwrap();
    let TypeExpressionKind::Import {
        specifier,
        qualifier,
        arguments,
        options,
    } = &observed.declarations()[0].body.kind
    else {
        panic!("expected the original import type");
    };
    assert_eq!(specifier, "./lib");
    assert_eq!(
        qualifier.and_then(|span| observed.text(span)),
        Some("Props")
    );
    let arguments = arguments.as_ref().unwrap();
    assert_eq!(arguments.len(), 1);
    assert_eq!(observed.text(arguments[0].span), Some("{ title: string }"));
    assert_eq!(
        options.and_then(|span| observed.text(span)),
        Some("{ with: { 'resolution-mode': 'import' } }")
    );
}

#[test]
fn ordinary_and_setup_contracts_keep_their_actual_selected_blocks_and_query_owners() {
    use vize_l1::container::vue::{DescriptorOptions, ScriptRole, Vue};
    let source = "<!--帧🧪-->\r\n<script lang='ts'>type Shared = { ordinary: string }</script><script setup lang='ts'>type Shared = { setup: number }</script>";
    let arena = Allocator::new();
    let descriptor = Vue.observe_descriptor(
        &arena,
        source,
        DescriptorOptions {
            version: vize_l0::config::VueVersion::V3,
            dialect: vize_l0::config::VueDialect::Vue,
            template: vize_l1::markup::htmlish::parse::SurfaceParseOptions::default(),
        },
    );
    let selected = descriptor.admitted().unwrap();
    let ordinary = selected.ordinary().unwrap();
    let setup = selected.setup().unwrap();
    assert_eq!(ordinary.role(), ScriptRole::Ordinary);
    assert_eq!(setup.role(), ScriptRole::Setup);
    assert!(ordinary.block().end() < setup.block().start());
    let profile = SourceType::from_path("script.ts").unwrap();
    let ordinary_program = AuthoredProgram::parse(&arena, ordinary.block(), profile);
    let setup_program = AuthoredProgram::parse(&arena, setup.block(), profile);
    let ordinary_facts = OriginalTypeDeclarations::observe(&ordinary_program).unwrap();
    let setup_facts = OriginalTypeDeclarations::observe(&setup_program).unwrap();
    assert_eq!(ordinary_facts.block_span(), ordinary.block().span());
    assert_eq!(setup_facts.block_span(), setup.block().span());
    assert_eq!(ordinary_facts.declarations()[0].name, "Shared");
    assert_eq!(setup_facts.declarations()[0].name, "Shared");
    let ordinary_query = ordinary_facts.query(0).unwrap();
    let setup_query = setup_facts.query(0).unwrap();
    assert_eq!(
        ordinary_facts.text(ordinary_facts.expression(&ordinary_query).unwrap().span),
        Some("{ ordinary: string }")
    );
    assert_eq!(
        setup_facts.text(setup_facts.expression(&setup_query).unwrap().span),
        Some("{ setup: number }")
    );
    assert_eq!(
        setup_facts.expression(&ordinary_query),
        Err(OriginalTypeQueryError::ForeignOwner)
    );
    assert_eq!(
        ordinary_facts.expression(&setup_query),
        Err(OriginalTypeQueryError::ForeignOwner)
    );
    assert!(
        ordinary_facts
            .text(setup_facts.declarations()[0].span)
            .is_none()
    );
    assert!(
        setup_facts
            .text(ordinary_facts.declarations()[0].span)
            .is_none()
    );
}
