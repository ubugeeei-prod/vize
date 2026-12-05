//! Native batch diagnostics must own the complete invalid static slot lookup.

use davinci_test_support::script_block_project as project;
use vize_l0::cstr;

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/",
            $file
        ))
    };
}

#[test]
fn native_checker_reports_only_the_unknown_declared_static_slot() {
    let diagnostics = project::check(&[
        ("src/Unknown.vue", fixture!("Unknown.vue.txt")),
        ("src/Valid.vue", fixture!("Valid.vue.txt")),
        ("src/Dynamic.vue", fixture!("Dynamic.vue.txt")),
        ("src/Untyped.vue", fixture!("Untyped.vue.txt")),
    ]);
    let locations: Vec<_> = diagnostics
        .iter()
        .map(|diagnostic| {
            let (at, rest) = diagnostic.split_once(": error ").expect("error diagnostic");
            cstr!("{at} {}", rest.split(':').next().expect("diagnostic code"))
        })
        .collect();
    assert_eq!(
        locations,
        ["src/Unknown.vue(4,23) TS7053"],
        "{diagnostics:#?}"
    );
}
