#![allow(
    clippy::disallowed_macros,
    clippy::disallowed_methods,
    clippy::disallowed_types
)]

use vize_ir_l3::dump::Page as L3Page;
use vize_ir_l3::trace::{TraceBackend, backend_trace_text, reference_trace_text};
use vize_ir_l3::values_dump::Page as ValuesPage;
use vize_ir_l3::verify::verify;
use vize_shared_lib::Allocator;
use vize_shared_lib::dump::{Dump, Mode as DumpMode};

#[test]
fn loop_reference_graph_and_values_are_rust_lowered() {
    let fixtures = davinci_test_support::l3_reference::fixtures();
    for name in ["keyed", "unkeyed", "nested"] {
        let stem = fixtures.join(format!("rust-lowered-loop-{name}"));
        let source = std::fs::read_to_string(stem.with_extension("template.txt")).unwrap();
        let allocator = Allocator::default();
        let (tree, errors) = vize_ir_l1::markup::parse(&allocator, source.trim_end());
        assert!(errors.is_empty(), "{errors:?}");
        let s2 = vize_ir_l1_to_l2::lower(&allocator, &tree, &errors);
        assert!(s2.diagnostics.is_empty(), "{:?}", s2.diagnostics);
        let lowered = vize_ir_l2_to_l3::lower(&allocator, &s2.artifact.root);
        assert_eq!(verify(&lowered.l3ir), []);
        for (extension, actual) in [
            (
                "s3.folio",
                L3Page::of(&lowered.l3ir)
                    .print_to_string(DumpMode::Full)
                    .to_string(),
            ),
            (
                "values.folio",
                ValuesPage::of(&lowered.l3ir)
                    .print_to_string(DumpMode::Full)
                    .to_string(),
            ),
            ("trace", reference_trace_text(&lowered.l3ir).to_string()),
            (
                "vdom.trace",
                backend_trace_text(TraceBackend::Vdom, &lowered.l3ir).to_string(),
            ),
            (
                "vapor.trace",
                backend_trace_text(TraceBackend::Vapor, &lowered.l3ir).to_string(),
            ),
        ] {
            let path = stem.with_extension(extension);
            if std::env::var("VIZE_UPDATE_LOOP_REFERENCE_FIXTURES").as_deref() == Ok("1") {
                std::fs::write(&path, format!("{}\n", actual.trim_end())).unwrap();
            }
            let expected = std::fs::read_to_string(&path).unwrap();
            assert_eq!(actual.trim_end(), expected.trim_end(), "{}", path.display());
        }
    }
}
