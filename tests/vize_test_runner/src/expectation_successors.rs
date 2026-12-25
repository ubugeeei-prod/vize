//! Explicit current authorities retain historical compiler packets unchanged.
use super::{ExpectedCase, load_expected, parse_snap_file};
use std::path::Path;

pub(super) fn load(path: &Path) -> Vec<ExpectedCase> {
    let mut cases = load_expected(path);
    let packet = if path.ends_with("tests/expected/vapor/component.snap") {
        Some(include_str!(
            "../../_fixtures/differential/compiler/vapor-root-fallthrough-8625/keep-alive-successor.snap"
        ))
    } else if path.ends_with("tests/expected/vapor/v-if.snap") {
        Some(include_str!(
            "../../_fixtures/differential/compiler/vapor-else-if-shapes/coverage-successor.snap"
        ))
    } else if path.ends_with("tests/expected/sfc/script-setup.snap") {
        Some(include_str!(
            "../../_fixtures/differential/compiler/setup-binding-kinds-12404/array-as-const-coverage-successor.snap"
        ))
    } else {
        None
    };
    if let Some(packet) = packet {
        for successor in parse_snap_file(packet) {
            replace_exact(&mut cases, successor);
        }
    }
    cases
}

fn replace_exact(cases: &mut [ExpectedCase], successor: ExpectedCase) {
    if let Some(original) = cases
        .iter_mut()
        .find(|case| case.name == successor.name && case.input == successor.input)
    {
        *original = successor;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use vize_shared_lib::String;

    #[test]
    fn current_authorities_replace_only_the_exact_historical_name_and_input() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .expect("test root");
        for (file, changed) in [
            ("vapor/component.snap", "KeepAlive"),
            ("vapor/v-if.snap", "v-if/v-else-if/v-else"),
            ("sfc/script-setup.snap", "array with as const"),
        ] {
            let path = root.join("expected").join(file);
            let before = load_expected(&path);
            let after = load(&path);
            assert_eq!(before.len(), after.len());
            let mut count = 0;
            for (old, new) in before.iter().zip(&after) {
                assert_eq!(old.name, new.name);
                assert_eq!(old.input, new.input);
                assert_eq!(old.has_errors, new.has_errors);
                if old.name == changed {
                    assert_ne!(old.expected, new.expected);
                    count += 1;
                } else {
                    assert_eq!(old.expected, new.expected);
                }
            }
            assert_eq!(count, 1, "one named authority for {file}");
        }
    }

    #[test]
    fn matching_the_name_without_the_input_cannot_replace_a_packet() {
        let make = |input: &str, expected: &str| ExpectedCase {
            name: String::from("same name"),
            input: String::from(input),
            expected: String::from(expected),
            has_errors: false,
        };
        let mut cases = vec![make("original", "historical output")];
        replace_exact(&mut cases, make("different", "new output"));
        assert_eq!(cases[0].expected, "historical output");
    }
}
