use super::{MAX_ENTRIES, MAX_FACT_BYTES, MAX_SOURCE_BYTES, ReachabilityParses, parse};
use oxc_span::SourceType;

#[test]
fn exact_consumed_bytes_and_full_grammar_reuse_only_owned_occurrences() {
    let cache = ReachabilityParses::default();
    let original = "import A from 'zebra'; const x = require('alpha'); import('beta');";
    let changed = "import A from 'other'; const x = require('alpha'); import('beta');";
    assert_eq!(original.len(), changed.len());
    assert_eq!(
        parse(original, SourceType::ts()).as_ref(),
        &[
            (
                vize_carton::String::from("zebra"),
                crate::PackageResolutionMode::Contextual
            ),
            (
                vize_carton::String::from("alpha"),
                crate::PackageResolutionMode::Require
            ),
            (
                vize_carton::String::from("beta"),
                crate::PackageResolutionMode::Import
            ),
        ]
    );
    let grammars = [
        SourceType::ts(),
        SourceType::tsx(),
        SourceType::d_ts(),
        SourceType::mjs(),
        SourceType::cjs(),
        SourceType::ts().with_module(true),
    ];
    for (index, grammar) in grammars.iter().enumerate() {
        for previous in &grammars[..index] {
            assert_ne!(grammar, previous);
        }
        let grammar = *grammar;
        for source in [original, changed, original] {
            assert_eq!(cache.collect(source, grammar), parse(source, grammar));
        }
    }
    let state = cache.state.lock().unwrap();
    assert_eq!(state.parses, 12);
    assert_eq!(state.hits, 6);
    assert_eq!(state.entries, 12);
}

#[test]
fn partial_parse_and_unicode_keep_the_uncached_order_and_resolution_modes() {
    let cache = ReachabilityParses::default();
    for source in [
        "import Early from 'first'; const broken = ; import Late from 'last';",
        "import A from '日本語🍣'; export { A } from '日本語🍣'; import type { T } from 'typed' with { 'resolution-mode': 'require' };",
        "const view = <Component value={import('jsx-only')} />; import 'after';",
    ] {
        for grammar in [SourceType::ts(), SourceType::tsx()] {
            for _ in 0..2 {
                assert_eq!(cache.collect(source, grammar), parse(source, grammar));
            }
        }
    }
}

#[test]
fn cache_limits_fall_back_to_fresh_parsing_without_losing_facts() {
    let cache = ReachabilityParses::default();
    for index in 0..MAX_ENTRIES + 2 {
        let source = vize_carton::cstr!("import 'item-{index}';");
        assert_eq!(
            cache.collect(&source, SourceType::ts()),
            parse(&source, SourceType::ts())
        );
    }
    let state = cache.state.lock().unwrap();
    assert_eq!(state.entries, MAX_ENTRIES);
    assert_eq!(state.parses, MAX_ENTRIES + 2);
    assert!(state.source_bytes <= MAX_SOURCE_BYTES);
    assert!(state.fact_bytes <= MAX_FACT_BYTES);
}

#[test]
fn cache_and_source_clones_release_their_facts_with_the_discovery() {
    let cache = ReachabilityParses::default();
    let weak = std::sync::Arc::downgrade(&cache.state);
    let clone = cache.clone();
    cache.collect("import 'owned';", SourceType::ts());
    drop(cache);
    assert!(weak.upgrade().is_some());
    drop(clone);
    assert!(weak.upgrade().is_none());
}

#[test]
fn a_file_edit_after_read_cannot_certify_old_facts_for_the_next_read() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("index.ts");
    let old = "export { default } from './Old.vue';\n";
    let new = "export { default } from './New.vue';\n";
    assert_eq!(old.len(), new.len());
    std::fs::write(&path, old).unwrap();
    let consumed = std::fs::read_to_string(&path).unwrap();
    std::fs::write(&path, new).unwrap();
    let cache = ReachabilityParses::default();
    assert_eq!(
        cache.collect(&consumed, SourceType::ts()),
        parse(old, SourceType::ts())
    );
    let current = std::fs::read_to_string(&path).unwrap();
    assert_eq!(
        cache.collect(&current, SourceType::ts()),
        parse(new, SourceType::ts())
    );
    assert_ne!(
        cache.collect(&consumed, SourceType::ts()),
        cache.collect(&current, SourceType::ts())
    );
}

#[test]
fn retained_source_byte_limit_keeps_later_inputs_correct() {
    let cache = ReachabilityParses::default();
    let padding = "x".repeat(64 * 1024);
    let count = MAX_SOURCE_BYTES / padding.len() + 2;
    for index in 0..count {
        let source = vize_carton::cstr!("/*{padding}*/ import 'large-{index}';");
        assert_eq!(
            cache.collect(&source, SourceType::ts()),
            parse(&source, SourceType::ts())
        );
    }
    {
        let state = cache.state.lock().unwrap();
        assert!(state.entries < count);
        assert!(state.source_bytes <= MAX_SOURCE_BYTES);
        assert_eq!(state.parses, count);
    }
    let rejected = vize_carton::cstr!("/*{padding}*/ import 'large-{}';", count - 1);
    assert_eq!(
        cache.collect(&rejected, SourceType::ts()),
        parse(&rejected, SourceType::ts())
    );
    let retained = vize_carton::cstr!("/*{padding}*/ import 'large-0';");
    assert_eq!(
        cache.collect(&retained, SourceType::ts()),
        parse(&retained, SourceType::ts())
    );
    let state = cache.state.lock().unwrap();
    assert_eq!(state.parses, count + 1);
    assert_eq!(state.hits, 1);
}

#[test]
fn retained_fact_byte_limit_keeps_rejected_and_retained_keys_correct() {
    let cache = ReachabilityParses::default();
    let count = 512;
    for index in 0..count {
        let source = imports(index);
        assert_eq!(
            cache.collect(&source, SourceType::ts()),
            parse(&source, SourceType::ts())
        );
    }
    {
        let state = cache.state.lock().unwrap();
        assert!(state.entries < count);
        assert!(state.entries < MAX_ENTRIES);
        assert!(state.source_bytes < MAX_SOURCE_BYTES);
        assert!(state.fact_bytes <= MAX_FACT_BYTES);
        assert_eq!(state.parses, count);
    }
    let rejected = imports(count - 1);
    assert_eq!(
        cache.collect(&rejected, SourceType::ts()),
        parse(&rejected, SourceType::ts())
    );
    let retained = imports(0);
    assert_eq!(
        cache.collect(&retained, SourceType::ts()),
        parse(&retained, SourceType::ts())
    );
    let state = cache.state.lock().unwrap();
    assert_eq!(state.parses, count + 1);
    assert_eq!(state.hits, 1);
}

fn imports(index: usize) -> vize_carton::String {
    let mut source = vize_carton::String::default();
    for slot in 0..1024 {
        source.push_str(&vize_carton::cstr!("import 'p_{index}_{slot}';\n"));
    }
    source
}

#[test]
fn identical_bytes_in_distinct_packages_keep_relative_edges_independent() {
    use crate::batch::virtual_project::{
        ReachabilityOutcome, ReachabilitySources, scan_package_route_reachability,
    };
    let root = tempfile::tempdir().unwrap();
    let package = |name: &str| {
        let directory = root.path().join(name);
        std::fs::create_dir_all(&directory).unwrap();
        let manifest = directory.join("package.json");
        std::fs::write(&manifest, "{}\n").unwrap();
        let entry = directory.join("index.ts");
        std::fs::write(&entry, "export { default } from './Leaf.vue';\n").unwrap();
        crate::PackageRoute {
            source_paths: vec![entry],
            dependency_paths: Vec::new(),
            source_targets: Vec::new(),
            package_root: directory.clone(),
            package_link_root: directory,
            manifest_path: manifest,
            package_name: Some("same-name".into()),
            workspace_source: false,
            nested_routes: Vec::new(),
        }
    };
    let first = package("first");
    let second = package("second");
    let first_leaf = first.package_root.join("Leaf.vue");
    let second_leaf = second.package_root.join("Leaf.vue");
    std::fs::write(&first_leaf, "<template />\n").unwrap();
    let cache = ReachabilityParses::default();
    let scan = |route: &crate::PackageRoute| {
        let mut sources = ReachabilitySources::with_parses(cache.clone());
        let mut calls = Vec::new();
        let result = scan_package_route_reachability(
            route,
            &mut sources,
            |importer, specifier| {
                let candidate = importer.parent().unwrap().join(specifier);
                calls.push(candidate.clone());
                (
                    candidate.is_file().then_some(candidate.clone()),
                    vec![candidate],
                )
            },
            |_, _, _| (None, Vec::new()),
        );
        (result, calls)
    };
    let (first_result, first_calls) = scan(&first);
    let (second_result, second_calls) = scan(&second);
    assert_eq!(first_result.outcome, ReachabilityOutcome::ReachesVue);
    assert_eq!(second_result.outcome, ReachabilityOutcome::DoesNotReachVue);
    assert_eq!(first_calls, vec![first_leaf.clone()]);
    assert_eq!(second_calls, vec![second_leaf.clone()]);
    assert!(first_result.inputs.contains(&first_leaf));
    assert!(!first_result.inputs.contains(&second_leaf));
    assert!(second_result.inputs.contains(&second_leaf));
    assert!(!second_result.inputs.contains(&first_leaf));
    let state = cache.state.lock().unwrap();
    assert_eq!(state.parses, 1);
    assert_eq!(state.hits, 1);
}

#[test]
fn a_source_larger_than_retention_budget_stays_uncached_and_correct() {
    let cache = ReachabilityParses::default();
    let padding = "x".repeat(MAX_SOURCE_BYTES);
    let source = vize_carton::cstr!("/*{padding}*/ import 'outside-budget';");
    for _ in 0..2 {
        assert_eq!(
            cache.collect(&source, SourceType::ts()),
            parse(&source, SourceType::ts())
        );
    }
    let state = cache.state.lock().unwrap();
    assert_eq!(state.parses, 2);
    assert_eq!(state.hits, 0);
    assert_eq!(state.entries, 0);
    assert_eq!(state.source_bytes, 0);
    assert_eq!(state.fact_bytes, 0);
}
