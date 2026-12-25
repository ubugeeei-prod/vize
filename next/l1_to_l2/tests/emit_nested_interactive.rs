//! Nested interactive-content recovery must match the shipped DOM lane once
//! L1 lowers to L2. The AIRI DOM corpus exposed this with same-named ancestor
//! wrappers around nested `<a>` and `<button>` elements.

#![expect(clippy::panic, reason = "tests assert by panicking")]
#![expect(
    clippy::disallowed_macros,
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "test fixtures and insta snapshots use std strings and format"
)]

use vize_compiler_emitter::targets::dom::artifact::emit_dom_source;
use vize_shared_lib::Allocator;

fn shipped(source: &str) -> String {
    let allocator = Allocator::new();
    let (_, errors, old) = vize_compiler_vdom::compile_template(&allocator, source);
    assert!(
        errors.iter().all(|error| error.is_compatibility_notice()),
        "{source}: shipped lane should recover with compatibility notices only: {errors:?}"
    );
    format!("{}\n{}", old.preamble, old.code)
}

fn emitted(source: &str) -> String {
    let allocator = Allocator::new();
    emit_dom_source(&allocator, source)
        .unwrap_or_else(|error| panic!("L2 DOM emit refused {source:?}: {error:?}"))
        .assembled()
        .to_string()
}

#[test]
fn nested_anchor_with_same_named_ancestor_matches_shipped_dom() {
    let source = r#"<div><a href="/"><div><a href="/foo">inner</a></div></a></div>"#;
    assert_eq!(emitted(source), shipped(source));
}

#[test]
fn nested_button_with_same_named_ancestor_matches_shipped_dom() {
    let source = "<div><button><div><button>bbb</button></div></button></div>";
    assert_eq!(emitted(source), shipped(source));
}

#[test]
fn direct_nested_anchor_matches_shipped_dom() {
    let source = "<a><a>x</a></a>";
    assert_eq!(emitted(source), shipped(source));
}

#[test]
fn direct_nested_button_matches_shipped_dom() {
    let source = "<button><button>x</button></button>";
    assert_eq!(emitted(source), shipped(source));
}

#[test]
fn foreign_anchor_children_stay_nested_and_match_shipped_dom() {
    let source = "<svg><a><a>x</a></a></svg>";
    assert_eq!(emitted(source), shipped(source));
}
