use super::{ScriptEffectError, ScriptEffectInput, visit_sfc_effect_facts};
use alloc::{format, string::String, vec::Vec};
use oxc_span::SourceType;
use vize_l0::{Allocator, SourceRoot, Span};
use vize_l1::{
    container::vue::ScriptRole,
    embed::authored_program::{
        AuthoredProgram,
        declarations::{
            DeclarationExport, ScriptDeclaration, ScriptDeclarationKind, ScriptDeclarations,
        },
    },
};

#[derive(Debug, PartialEq, Eq)]
struct OwnedDeclaration {
    name: String,
    span: Span,
    kind: ScriptDeclarationKind,
    export: DeclarationExport,
}

fn own_declaration(row: ScriptDeclaration<'_>) -> OwnedDeclaration {
    let ScriptDeclaration {
        name,
        span,
        kind,
        export,
    } = row;
    OwnedDeclaration {
        name: String::from(name),
        span,
        kind,
        export,
    }
}

#[test]
fn original_roles_keep_ordered_edges_and_declaration_coordinates_in_every_grammar() {
    let ordinary = "import {ref as r,computed as c,watch as w} from 'vue'; export const source=r(0); const left=c(()=>right.value); const right=c(()=>left.value);";
    let setup = "const inherited=c(()=>source.value); const {deep:[definePageMeta],...rest}=input; const local=r(1); const after=c(()=>local.value); w(()=>[source.value,local.value],()=>{});";
    for (lang, path) in [
        ("js", "script.js"),
        ("jsx", "script.jsx"),
        ("ts", "script.ts"),
        ("tsx", "script.tsx"),
    ] {
        let grammar = SourceType::from_path(path).unwrap();
        let text =
            format!("<!--帧🧪-->\r\n<script>{ordinary}</script><script setup>{setup}</script>");
        let root = SourceRoot::new(&text).unwrap();
        let arena = Allocator::new();
        let originals = [ordinary, setup].map(|source| {
            let start = text.find(source).unwrap();
            AuthoredProgram::parse(
                &arena,
                root.block(&text[start..start + source.len()], start as u32)
                    .unwrap(),
                grammar,
            )
        });
        let selected = originals.each_ref().map(|original| {
            ScriptEffectInput::new(original.block().source(), Some(lang), original).unwrap()
        });
        let mut rows = Vec::new();
        let native = visit_sfc_effect_facts(Some(&selected[0]), Some(&selected[1]), |role, row| {
            rows.push((role, own_declaration(row)));
        })
        .unwrap();
        let mut expected_rows = Vec::new();
        for (role, original) in [
            (ScriptRole::Ordinary, &originals[0]),
            (ScriptRole::Setup, &originals[1]),
        ] {
            ScriptDeclarations::new(original)
                .unwrap()
                .visit(|row| expected_rows.push((role, own_declaration(row))));
        }
        assert_eq!(rows, expected_rows);
        for (_, row) in &rows {
            assert_eq!(row.span.slice(&text), row.name.as_str());
        }
        let old = vize_croquis::build_effect_graph_from_sfc_scripts(
            Some(vize_croquis::EffectGraphScript::new(ordinary, Some(lang))),
            Some(vize_croquis::EffectGraphScript::new(setup, Some(lang))),
        );
        assert!(native.edges().eq(old.edges()), "{lang}: {native:?} {old:?}");
        assert_eq!(native.summary(), old.summary());
        assert_eq!(native.find_cycle(), old.find_cycle());
        assert_eq!(native.summary().edge_count, 6);
        assert_eq!(native.summary().cycle_count, 1);
        let watch = format!("setup:watch@{}", setup.find("w(").unwrap());
        assert_eq!(
            native
                .edges()
                .map(|edge| (edge.from.as_str(), edge.to.as_str()))
                .collect::<Vec<_>>(),
            [
                ("script:left", "script:right"),
                ("script:right", "script:left"),
                ("setup:inherited", "script:source"),
                ("setup:after", "setup:local"),
                (watch.as_str(), "setup:local"),
                (watch.as_str(), "script:source"),
            ]
        );
    }
}

#[test]
fn setup_shadowing_replaces_ordinary_sources_and_aliases_without_reordering_edges() {
    let ordinary = "import {ref as r,computed as c} from 'vue'; const source=r(0); const original=c(()=>source.value);";
    for setup in [
        "const source=9; const next=c(()=>source.value);",
        "function c(){} const next=c(()=>source.value);",
        "const r=other; const local=r(1); const next=c(()=>local.value+source.value);",
        "import type {r} from 'types'; const local=r(1); const next=c(()=>local.value+source.value);",
        "import {computed as c} from 'vue'; const source=r(1); const next=c(()=>source.value);",
        "const {deep:[source],...rest}=other; const next=c(()=>source.value);",
    ] {
        let source = format!("<script>{ordinary}</script><script setup>{setup}</script>");
        let root = SourceRoot::new(&source).unwrap();
        let arena = Allocator::new();
        let syntax = [ordinary, setup].map(|block| {
            let start = source.find(block).unwrap();
            AuthoredProgram::parse(
                &arena,
                root.block(&source[start..start + block.len()], start as u32)
                    .unwrap(),
                SourceType::from_path("script.ts").unwrap(),
            )
        });
        let input = syntax.each_ref().map(|original| {
            ScriptEffectInput::new(original.block().source(), Some("ts"), original).unwrap()
        });
        let native = visit_sfc_effect_facts(Some(&input[0]), Some(&input[1]), |_, _| {}).unwrap();
        let old = vize_croquis::build_effect_graph_from_sfc_scripts(
            Some(vize_croquis::EffectGraphScript::new(ordinary, Some("ts"))),
            Some(vize_croquis::EffectGraphScript::new(setup, Some("ts"))),
        );
        assert!(
            native.edges().eq(old.edges()),
            "{setup}: {native:?} {old:?}"
        );
        assert_eq!(native.summary(), old.summary(), "{setup}");
        assert_eq!(native.find_cycle(), old.find_cycle(), "{setup}");
    }
}

#[test]
fn hoisted_scope_and_first_argument_reads_match_the_independent_compatibility_builder() {
    // The reference builder retains the published parser policy. This battery
    // deliberately covers the statement and expression forms that policy reads.
    for body in [
        "const later=computed(()=>source.value); const source=ref(0);",
        "const source=ref(0); const next=(computed(()=>source.value)); watch(()=>source.value,()=>source.value);",
        "const source=ref(0); const next=computed((source)=>source.value);",
        "const source=ref(0); const next=computed(function(source){return source.value});",
        "const source=ref(0); const next=computed(()=>{const source=other;return source.value});",
        "const source=ref(0); const next=computed(()=>{{const source=other; source.value;} return source.value});",
        "const source=ref(0); const next=computed(()=>{if(flag){return source.value}else{return other}});",
        "const source=ref(0); const next=computed(()=>({[source.value]:source.value,...source.value}));",
        "const source=ref(0); const next=computed(()=>[source?.value, fn(source.value), source.value++]);",
        "const source=ref(0); const next=computed(()=>((source.value=source.value),!source.value));",
        "const source=ref(0); const next=computed(()=>source.value as number);",
        "const source=ref(0); const next=computed(()=>source.value satisfies number);",
        "const source=ref(0); const {x}=watchEffect(()=>source.value);",
        "const source=ref(0); watchEffect(); computed(()=>source.value);",
        "function watchEffect(){} const source=ref(0); watchEffect(()=>source.value);",
        "export default function computed(){} const source=ref(0); const next=computed(()=>source.value);",
    ] {
        let arena = Allocator::new();
        let original = AuthoredProgram::parse(
            &arena,
            SourceRoot::new(body).unwrap().whole_block(),
            SourceType::from_path("script.ts").unwrap(),
        );
        let input = ScriptEffectInput::new(body, Some("ts"), &original).unwrap();
        let native = visit_sfc_effect_facts(None, Some(&input), |_, _| {}).unwrap();
        let old = vize_croquis::build_effect_graph_from_sfc_scripts(
            None,
            Some(vize_croquis::EffectGraphScript::new(body, Some("ts"))),
        );
        assert!(native.edges().eq(old.edges()), "{body}: {native:?} {old:?}");
        assert_eq!(native.summary(), old.summary(), "{body}");
        assert_eq!(native.find_cycle(), old.find_cycle(), "{body}");
    }
}

#[test]
fn original_source_grammar_recovery_and_cross_role_selection_are_typed_refusals() {
    let source = "const source=ref(0);";
    let copied = String::from(source);
    let arena = Allocator::new();
    let original = AuthoredProgram::parse(
        &arena,
        SourceRoot::new(source).unwrap().whole_block(),
        SourceType::from_path("script.ts").unwrap(),
    );
    assert!(matches!(
        ScriptEffectInput::new(&copied, Some("ts"), &original),
        Err(ScriptEffectError::Source)
    ));
    assert!(matches!(
        ScriptEffectInput::new(source, Some("tsx"), &original),
        Err(ScriptEffectError::Grammar)
    ));
    let input = ScriptEffectInput::new(source, Some("ts"), &original).unwrap();
    assert!(matches!(
        visit_sfc_effect_facts(Some(&input), Some(&input), |_, _| {}),
        Err(ScriptEffectError::OverlappingBlocks)
    ));
    let separate = AuthoredProgram::parse(
        &arena,
        SourceRoot::new(&copied).unwrap().whole_block(),
        SourceType::from_path("script.ts").unwrap(),
    );
    let other = ScriptEffectInput::new(&copied, Some("ts"), &separate).unwrap();
    assert!(matches!(
        visit_sfc_effect_facts(Some(&input), Some(&other), |_, _| {}),
        Err(ScriptEffectError::Source)
    ));
    let malformed = "const source=ref(0); const broken=";
    let recovered = AuthoredProgram::parse(
        &arena,
        SourceRoot::new(malformed).unwrap().whole_block(),
        SourceType::from_path("script.ts").unwrap(),
    );
    assert!(matches!(
        ScriptEffectInput::new(malformed, Some("ts"), &recovered),
        Err(ScriptEffectError::Syntax(_))
    ));
    let empty = AuthoredProgram::parse(
        &arena,
        SourceRoot::new("").unwrap().whole_block(),
        SourceType::from_path("script.ts").unwrap(),
    );
    let input = ScriptEffectInput::new(empty.block().source(), Some("ts"), &empty).unwrap();
    let graph = visit_sfc_effect_facts(None, Some(&input), |_, _| panic!("empty script")).unwrap();
    assert_eq!(graph.summary().edge_count, 0);
}
