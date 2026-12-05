//! An invalid indexed slot lookup starts before the navigable name text.

use std::path::Path;

use super::super::{ContentMapperSpanKind, generate_vue_content_mapper_transform};
use crate::batch::ContentMapperSpan;

const SOURCE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/content-mapper-slot-name/src/Unknown.vue.txt"
));

#[test]
fn static_slot_access_has_a_diagnostic_owner_at_its_opening_parenthesis() {
    let result = generate_vue_content_mapper_transform(Path::new("Unknown.vue"), SOURCE)
        .expect("slot outlet transform");
    let marker = "__vizeSlotOutlet(";
    let access = result
        .text
        .find("__vizeSlotOutlet((undefined as unknown as $Slots)[\"nope\"])")
        .expect("checked slot access")
        + marker.len();
    let name = SOURCE.find("name=\"nope\"").expect("authored name") + "name=\"".len();
    let owners: Vec<_> = result
        .mappings
        .iter()
        .filter(|span| (span.0[0]..span.0[0] + span.0[1]).contains(&access))
        .copied()
        .collect();
    assert_eq!(
        owners,
        [ContentMapperSpan([
            access,
            1,
            name,
            "nope".len(),
            ContentMapperSpanKind::Atom as usize,
            super::super::span_features::CONTENT_MAPPER_SPAN_FEATURES_ATOM,
        ])]
    );
    let ignored = result
        .diagnostic_directives
        .iter()
        .flat_map(|table| &table.directives)
        .filter(|directive| {
            let [_, _, start, end, policy, _] = directive.0;
            policy == 0 && (start..end).contains(&access)
        })
        .count();
    assert_eq!(
        ignored, 0,
        "unknown slot diagnostics must not be scaffold ignores"
    );
}
