//! Invert the instance-only spread probe before older emitter custody.
use super::support;
use std::fs;

const PRODUCER: &str =
    "crates/vize_canon/src/virtual_ts/scope/component_events/generic_inference.rs";
/// `(before, after)` for each edit of the producer.
const HUNKS: [(&str, &str); 2] = [
    (
        "        let probe_type = cstr!(\n",
        "        // Probe instance props only: a generic's would read type parameters as their constraints.\n        let probe_type = cstr!(\n",
    ),
    (
        "? P : {{}} : typeof {} extends (props: infer P, ...args: any[]) => any ? P : {{}}, A>)(\\n\",\n            ctx.indent,\n            ctx.component_ref,\n",
        "? P : {{}} : {{}}, A>)(\\n\",\n            ctx.indent,\n",
    ),
];

fn recorded() -> String {
    let frozen = support::repository().join("tests/_fixtures/byte-custody");
    fs::read_to_string(frozen.join(PRODUCER)).unwrap()
}

/// The producer before the probe skipped generic components. Other images
/// pass through; the layers below authenticate them.
pub(super) fn source_before(path: &str, current: String) -> String {
    if path != PRODUCER {
        return current;
    }
    let previous = HUNKS.iter().fold(current.clone(), |text, (before, after)| {
        text.replacen(after, before, 1)
    });
    if previous == recorded() {
        previous
    } else {
        current
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn current_producer_restores_its_exact_predecessor() {
        let current = fs::read_to_string(support::repository().join(PRODUCER)).unwrap();
        let previous = source_before(PRODUCER, current.clone());
        assert_ne!(previous, current);
        assert_eq!(previous, recorded());
        assert_eq!(source_before(PRODUCER, previous.clone()), previous);
        assert_eq!(source_before("other.rs", current.clone()), current);
        for mutated in [
            format!("{current}{current}"),
            current.replacen(HUNKS[1].1, "", 1),
        ] {
            assert_eq!(source_before(PRODUCER, mutated.clone()), mutated);
        }
    }
}
