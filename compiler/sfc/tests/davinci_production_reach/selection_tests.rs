use std::collections::BTreeMap;

use vize_compiler_sfc::{SfcParseOptions, parse_sfc};
use vize_shared_lib::profiler::{CounterEntry, CounterSummary, global_profiler};

use super::parity::parity_failures;
use super::tally::{Lane, Tally, classify_route};
use crate::Sweep;
use vize_compiler_sfc::dom_differential::shapes::{Shape, compile, explicit_vapor_source};

fn vapor_counter() -> CounterSummary {
    CounterSummary {
        entries: vec![CounterEntry {
            name: "l3.vapor.accepted",
            samples: 1,
            total: 1,
            average: 1.0,
            min: 1,
            max: 1,
        }],
    }
}

fn dom_failures(lane: Lane) -> Vec<String> {
    let mut tally = Tally::default();
    tally.record(lane);
    let sweep = Sweep {
        files: 1,
        unreadable: 0,
        parse_errors: 0,
        without_template: 0,
        tallies: BTreeMap::from([("dom_inline", (Shape::DomInline, tally))]),
    };
    parity_failures(&sweep)
}

#[test]
fn source_vapor_route_requires_a_real_vapor_selection() {
    let _guard = crate::PROFILER_TEST_LOCK.lock().unwrap();
    for source in [
        "<script setup vapor>const x = 1</script><template>{{ x }}</template>",
        "<script vapor>const y = 1</script><template>{{ y }}</template>",
    ] {
        let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
        assert!(explicit_vapor_source(&descriptor));
        for shape in [Shape::DomInline, Shape::DomModule] {
            let profiler = global_profiler();
            profiler.clear();
            profiler.enable();
            let output = compile(&descriptor, "explicit-vapor.vue", shape);
            let counters = profiler.counter_summary();
            profiler.disable();
            profiler.clear();
            output.expect("explicit Vapor source compiles");
            assert_eq!(
                classify_route(shape, &counters, true),
                Ok(Lane::RoutedVapor),
                "{shape:?}: {source}"
            );
        }
    }
    assert!(dom_failures(Lane::RoutedVapor).is_empty());
}

#[test]
fn missing_dom_selection_still_fails_for_dom_and_unproven_vapor_routes() {
    let descriptor = parse_sfc("<template>hi</template>", SfcParseOptions::default()).unwrap();
    assert!(!explicit_vapor_source(&descriptor));

    let expected =
        vec!["dom_inline: 1 DOM template compiles recorded no selection counter: []".to_owned()];
    let no_counters = CounterSummary { entries: vec![] };
    assert_eq!(
        dom_failures(classify_route(Shape::DomInline, &no_counters, false).unwrap()),
        expected
    );
    assert_eq!(
        dom_failures(classify_route(Shape::DomInline, &no_counters, true).unwrap()),
        expected
    );
    assert_eq!(
        dom_failures(classify_route(Shape::DomInline, &vapor_counter(), false).unwrap()),
        expected
    );
}

#[test]
fn script_sfc_template_error_is_not_an_unrecorded_dom_selection() {
    let _guard = crate::PROFILER_TEST_LOCK.lock().unwrap();
    let source = "<template><h4 :class=\"premium\" class=\"\" class=\"shop_title\">{{ name }}</h4></template>\n<script>export default { data() { return { name: 'Shop', premium: '' } } }</script>\n";
    let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
    for shape in [Shape::DomInline, Shape::DomModule] {
        let selected = compile(&descriptor, "shoplist.vue", shape)
            .expect("normal script keeps the template error on Ok");
        assert!(
            selected
                .errors
                .iter()
                .any(|error| error.code.as_deref() == Some("TEMPLATE_ERROR")),
            "{shape:?}: {:?}",
            selected.errors
        );
        let mut tally = Tally::default();
        crate::measure(&descriptor, "shoplist.vue", shape, &mut tally);
        assert_eq!(
            tally.sfc_errors.get("TEMPLATE_ERROR"),
            Some(&1),
            "{shape:?}"
        );
        assert_eq!(tally.templates, 0, "{shape:?}");
        assert_eq!(tally.unrecorded, 0, "{shape:?}");
        assert!(
            tally.divergences.is_empty(),
            "{shape:?}: {:?}",
            tally.divergences
        );
    }
}
