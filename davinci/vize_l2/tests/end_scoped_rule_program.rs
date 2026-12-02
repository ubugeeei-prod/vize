#![expect(clippy::unwrap_used, reason = "fixed neutral rule contract rows")]

use vize_l0::{SourceRoot, Span, String};
use vize_l2::style::{EndScopedRuleIssue, EndScopedRuleProgram, Property, RuleRun};

fn run(selector: &str) -> RuleRun<'static> {
    RuleRun {
        selector: String::from(selector),
        selector_span: Span::new(0, 2),
        group: 0,
        declarations: vec![Property {
            name: "width",
            value: String::from("2px"),
            name_span: Span::new(3, 8),
            value_span: Span::new(9, 12),
        }],
    }
}

#[test]
fn finished_neutral_selectors_and_original_ranges_establish_the_scope_contract() {
    let root = SourceRoot::new(".a width 2px").unwrap();
    for selector in [".a", "div", "div.a.b", ".a .b", "_root.a-c"] {
        let program = EndScopedRuleProgram::new(root.whole_block(), vec![run(selector)]).unwrap();
        assert_eq!(program.runs().len(), 1);
        assert_eq!(program.block().source(), root.whole_block().source());
    }
}

#[test]
fn unsupported_scope_positions_and_foreign_ranges_cannot_acquire_the_sealed_proof() {
    let root = SourceRoot::new(".a width 2px").unwrap();
    for selector in [
        "",
        ".a:hover",
        ".a, .b",
        ".a > .b",
        ".a::before",
        ".a\\62",
        "[a]",
        ".a.",
        ".a..b",
        "&.a",
    ] {
        assert!(matches!(
            EndScopedRuleProgram::new(root.whole_block(), vec![run(selector)]),
            Err(EndScopedRuleIssue::Selector(Span { start: 0, end: 2 }))
        ));
    }
    let mut foreign_selector = run(".a");
    foreign_selector.selector_span = Span::new(0, 99);
    assert!(matches!(
        EndScopedRuleProgram::new(root.whole_block(), vec![foreign_selector]),
        Err(EndScopedRuleIssue::Provenance(Span { start: 0, end: 99 }))
    ));
    let mut foreign_name = run(".a");
    if let Some(property) = foreign_name.declarations.first_mut() {
        property.name_span = Span::new(2, 8);
    }
    assert!(matches!(
        EndScopedRuleProgram::new(root.whole_block(), vec![foreign_name]),
        Err(EndScopedRuleIssue::Provenance(Span { start: 2, end: 8 }))
    ));
    let mut foreign_value = run(".a");
    if let Some(property) = foreign_value.declarations.first_mut() {
        property.value_span = Span::new(9, 99);
    }
    assert!(matches!(
        EndScopedRuleProgram::new(root.whole_block(), vec![foreign_value]),
        Err(EndScopedRuleIssue::Provenance(Span { start: 9, end: 99 }))
    ));
}
