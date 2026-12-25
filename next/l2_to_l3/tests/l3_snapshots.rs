//! TS-17 L2 to L3 pass snapshots.
//!
//! These are full normalized L3 Dump snapshots plus the exported partition
//! facts. Targeted structural tests can miss a stale pass decision; the
//! snapshot is the oracle for the whole lowered artifact.

use vize_ir_l2_to_l3::lower;
use vize_ir_l2_to_l3::partition::dump::Page as PartitionPage;
use vize_ir_l3::dump::Page as L3Page;
use vize_ir_l3::verify::verify;
use vize_shared_lib::dump::{Dump, Mode as DumpMode};
use vize_shared_lib::{Allocator, String};

macro_rules! assert_l3_snapshot {
    ($value:expr) => {{
        #[allow(clippy::disallowed_macros)]
        {
            ::insta::assert_snapshot!($value);
        }
    }};
}

fn snapshot(source: &str) -> String {
    let allocator = Allocator::default();
    let (tree, errors) = vize_ir_l1::markup::parse(&allocator, source);
    let s2 = vize_ir_l1_to_l2::lower(&allocator, &tree, &errors);
    let lowered = lower(&allocator, &s2.artifact.root);
    assert_eq!(verify(&lowered.l3ir), []);

    let mut output = L3Page::of(&lowered.l3ir).print_to_string(DumpMode::Full);
    output.push_str(
        PartitionPage::of(&lowered.partition)
            .print_to_string(DumpMode::Full)
            .as_str(),
    );
    output
}

#[test]
fn static_and_dynamic_template_snapshots_l3_folio() {
    assert_l3_snapshot!(snapshot(
        r#"<main class="shell"><button :disabled="locked" @click="save">{{ label }}</button></main>"#
    ));
}

#[test]
fn control_and_slots_template_snapshots_l3_folio() {
    assert_l3_snapshot!(snapshot(
        r#"<section><p v-if="ready">ready</p><slot name="body"><span v-text="fallback" /></slot></section>"#
    ));
}
