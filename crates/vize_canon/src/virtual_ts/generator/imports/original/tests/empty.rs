use super::*;
use crate::virtual_ts::generator::script_module;
use crate::virtual_ts::types::VirtualTsGenerationOptions;

#[test]
fn complete_empty_original_facts_keep_documents_mappings_and_module_facts() {
    let arena = Allocator::new();
    for (script, whitespace) in [
        ("", true),
        ("\n", true),
        (" \t\r\n\u{feff}\u{2028}", true),
        ("// comment\n", false),
        ("/* comment */", false),
        ("<!-- comment\n", false),
        ("'use strict';", false),
        ("#!/usr/bin/env node\n", false),
        (";", false),
    ] {
        let block = SourceRoot::new(script).unwrap().block(script, 0).unwrap();
        let original = AuthoredProgram::parse(&arena, block, SourceType::ts());
        let facts = OriginalImportFacts::new(&original).unwrap();
        assert_eq!(facts.whitespace_source().is_some(), whitespace, "{script}");
        let summary = analyze(script, true, None);
        let options = VirtualTsOptions::default();
        let actual = generate_virtual_ts_with_original_imports(
            &summary, script, None, 0, 0, &options, &facts,
        )
        .unwrap();
        let expected =
            generate_virtual_ts_with_offsets(&summary, Some(script), None, 0, 0, &options);
        same(&actual, &expected, script);
        let actual = script_module::collect(
            None,
            script,
            false,
            VirtualTsGenerationOptions {
                original_imports: Some(&facts),
                ..Default::default()
            },
        );
        let expected = script_module::collect_script_module_plan(None, script, false);
        assert_eq!(actual.spans, expected.spans, "{script}");
        assert_eq!(actual.exported_types, expected.exported_types, "{script}");
        assert_eq!(actual.bound_types, expected.bound_types, "{script}");
        assert_eq!(actual.literal_lines, expected.literal_lines, "{script}");
        assert_eq!(
            actual.shares_listener_relations(None),
            expected.shares_listener_relations(None),
            "{script}"
        );
        assert!(actual.tsx_arrows.is_empty());
        if whitespace {
            let boundaries = [0];
            let bounded = script_module::collect(
                None,
                script,
                false,
                VirtualTsGenerationOptions {
                    original_imports: Some(&facts),
                    script_syntax_boundaries: &boundaries,
                    ..Default::default()
                },
            );
            assert!(!bounded.shares_listener_relations(None));
        }
    }
}

#[test]
fn empty_originals_keep_physical_source_grammar_and_recovery_refusals() {
    let script = "\n";
    let arena = Allocator::new();
    let block = SourceRoot::new(script).unwrap().block(script, 0).unwrap();
    let original = AuthoredProgram::parse(&arena, block, SourceType::ts());
    let facts = OriginalImportFacts::new(&original).unwrap();
    let summary = analyze(script, true, None);
    let copied = script.to_owned();
    assert!(matches!(
        generate_virtual_ts_with_original_imports(
            &summary,
            &copied,
            None,
            0,
            0,
            &VirtualTsOptions::default(),
            &facts,
        ),
        Err(OriginalImportError::Source)
    ));
    let other = "class Local {}";
    let unjoined = script_module::collect(
        None,
        other,
        false,
        VirtualTsGenerationOptions {
            original_imports: Some(&facts),
            ..Default::default()
        },
    );
    assert_eq!(
        unjoined.bound_types,
        FxHashSet::from_iter([CompactString::new("Local")])
    );
    let wrong_grammar = AuthoredProgram::parse(&arena, block, SourceType::tsx());
    assert!(matches!(
        OriginalImportFacts::new(&wrong_grammar),
        Err(OriginalImportError::Grammar)
    ));
    let damaged = "/*";
    let block = SourceRoot::new(damaged).unwrap().block(damaged, 0).unwrap();
    let original = AuthoredProgram::parse(&arena, block, SourceType::ts());
    assert!(matches!(
        OriginalImportFacts::new(&original),
        Err(OriginalImportError::Syntax(_))
    ));
}
