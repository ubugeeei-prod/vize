//! Restore the complete frozen constructor before the mirror-only export.

use super::support;
use std::fs;

const SOURCE: &str = "crates/vize_canon/src/virtual_ts/generator/component_constructors.rs";
const BEFORE: &str = "16a03c4ef2936ea7d6454630fa1389323b86fa1813307cc8db3170c99bae79f4";
const AFTER: &str = "6dffd584cd8762671339be0b9bd257fac93bc2d76ad98c5e593d96eb57ad7fd5";
const ADDITION: &str = r#"        // Declaration consumers can name the signature instead of recursively
        // serializing its conditional return through every registered child.
        if aliases.hoist_shared_preamble
            && aliases.has_authored_default
            && !aliases.named_component_export
        {
            ts.push_str("export ");
        }
"#;

pub(super) fn source_before(path: &str, current: String) -> String {
    let current = super::named_component::source_before(path, current);
    if path != SOURCE || support::hash(current.as_bytes()) != AFTER {
        return current;
    }
    assert_eq!(current.matches(ADDITION).count(), 1);
    let previous = current.replacen(ADDITION, "", 1);
    let frozen = fs::read_to_string(
        support::repository().join(format!("tests/_fixtures/byte-custody/{SOURCE}")),
    )
    .unwrap();
    assert_eq!(previous.len(), 12_480);
    assert_eq!(support::hash(previous.as_bytes()), BEFORE);
    assert_eq!(previous, frozen);
    previous
}

#[test]
fn constructor_export_preserves_the_complete_frozen_predecessor() {
    let current = fs::read_to_string(support::repository().join(SOURCE)).unwrap();
    let previous = source_before(SOURCE, current.clone());
    assert_eq!(support::hash(previous.as_bytes()), BEFORE);
    assert_eq!(source_before(SOURCE, previous.clone()), previous);
    let changed = current.replace(
        "type $ComponentConstructor = new",
        "type $ComponentConstructor = abstract new",
    );
    assert_eq!(source_before(SOURCE, changed.clone()), changed);
}
