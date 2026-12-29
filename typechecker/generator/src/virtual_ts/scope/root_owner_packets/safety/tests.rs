//! Relocation proof laws.

use super::*;
use vize_semantic::{Analyzer, AnalyzerOptions};

#[test]
fn cached_proof_keeps_effects_captures_and_uninitialized_reads_in_place() {
    let script = "const stable = 1; const noop = () => {}; let mutable = 1; declare const declared: number; const café = 2;";
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup(script);
    let summary = analyzer.finish();
    crate::virtual_ts::script_facts::with_bindings(&summary, |bindings| {
        let mut safety = RelocationSafety::new(Some(script), bindings);
        assert!(safety.values.is_empty());
        assert!(safety.initialized.get().is_none());
        for (index, (value, allowed)) in [
            ("{ role: null, tags: [] }", true),
            ("stable", true),
            ("café", true),
            ("[stable, { label: '😀' }]", true),
            ("(field) => !!field", true),
            ("(field) => [field, { value: !field }]", true),
            ("mutable", false),
            ("declared", false),
            ("missing", false),
            ("stable.value", false),
            ("noop()", false),
            ("mutable = 1", false),
            ("mutable++", false),
            ("{ get value() { return stable } }", false),
            ("{ [stable]: 1 }", false),
            ("[...stable]", false),
            ("(field) => stable", false),
            ("(field = stable) => field", false),
            ("({field}) => field", false),
            ("(...field) => field", false),
            ("async (field) => field", false),
            ("(field) => field.value", false),
            ("(field) => noop(field)", false),
            ("(field) => field++", false),
            ("(field) => () => field", false),
            ("(field) => this", false),
            ("(field: typeof stable.value) => !!field", false),
            ("(field: number) => !!field", false),
            ("(field): typeof stable.value => field", false),
            ("(field) => field as typeof stable.value", false),
            ("(field) => field satisfies typeof stable.value", false),
            ("(field) => <typeof stable.value>field", false),
            ("stable as typeof stable.value", false),
            ("stable satisfies typeof stable.value", false),
            ("<typeof stable.value>stable", false),
        ]
        .into_iter()
        .enumerate()
        {
            let prop = PassedProp {
                name: "value".into(),
                name_is_dynamic: false,
                value: Some(value.into()),
                start: index as u32,
                end: index as u32 + 1,
                is_dynamic: true,
            };
            assert_eq!(safety.allows(3, &prop), allowed, "{value}");
            let cached = safety.values.len();
            assert_eq!(safety.allows(3, &prop), allowed, "cached {value}");
            assert_eq!(safety.values.len(), cached);
            assert_eq!(
                safety.allows(4, &prop),
                allowed,
                "another lexical scope {value}"
            );
            assert_eq!(safety.values.len(), cached + 1);
        }
    });
}

#[test]
fn only_read_only_destructuring_loop_aliases_are_plain_reads() {
    for (alias, read_only) in [
        ("{ id }", true),
        ("{ id: key, meta: { tags } }", true),
        ("[first, , third]", true),
        ("{ id, ...rest }", true),
        ("[head, ...tail]", true),
        ("{ id = 1 }", false),
        ("[first = fallback()]", false),
        ("{ [key]: value }", false),
        ("{ id }: Row", false),
        ("(id)", false),
        ("{ id", false),
        ("{id}) => 0, ({other}", false),
        ("{ id, nested: { value = 1 } }", false),
        ("[a, { [key]: b }]", false),
    ] {
        assert_eq!(read_only_pattern(alias), read_only, "{alias}");
    }
}

mod handler_tests {
    use super::super::RelocationSafety;
    use vize_semantic::{Analyzer, AnalyzerOptions};

    #[test]
    fn only_render_time_handler_reads_need_an_initialized_const() {
        let script = "const onPick = () => {}; let later = () => {}; const box = { onPick };";
        let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
        analyzer.analyze_script_setup(script);
        let summary = analyzer.finish();
        crate::virtual_ts::script_facts::with_bindings(&summary, |bindings| {
            let safety = RelocationSafety::new(Some(script), bindings);
            for (handler, deferred) in [
                ("onPick", true),
                ("(n) => takes(n)", true),
                ("function (n) { takes(n) }", true),
                ("takes($event)", true),
                ("count++; other()", true),
                ("later", false),
                ("box.onPick", false),
                ("missing", false),
                ("takes(", false),
            ] {
                assert_eq!(safety.deferred_handler(handler), deferred, "{handler}");
            }
        });
    }
}
