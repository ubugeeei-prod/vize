//! A diagnostic names only what its user can map back to their code.
//!
//! Every name a message prints must be one the case's own sources spell or
//! one Vue's public types declare; a generated spelling (`$`-prefixed type
//! aliases, `__`-prefixed markers and helpers) is a defect. Cases that still
//! print one are listed, name by name, in the remaining record: a new
//! generated name fails here, and so does a listed one that no longer
//! appears, so the record only shrinks.
use super::super::fix_history_contract::{Case, Diagnostic};
use super::super::fix_history_observation::digest;
use std::collections::BTreeSet;
use std::path::Path;

const REMAINING: &str = "tests/_fixtures/tooling/generated-display-names/remaining.json";
const REMAINING_SHA256: &str = "5511c2a9378e95b2bdef3d4e3cd5bfaa40033efc101892abdd3ae838a177c632";

/// Underscore-prefixed names Vue's own public types declare.
const VUE_PUBLIC: [&str; 11] = [
    "__name",
    "__file",
    "__vccOpts",
    "__defaults",
    "__vapor",
    "__multiRoot",
    "__scopeId",
    "__hmrId",
    "__emits",
    "__props",
    "__asyncLoader",
];

fn generated(name: &str) -> bool {
    let dollar = name
        .strip_prefix('$')
        .is_some_and(|rest| rest.starts_with(|first: char| first.is_ascii_uppercase()));
    let underscored = name
        .strip_prefix("__")
        .is_some_and(|rest| rest.starts_with(|first: char| first.is_ascii_alphabetic()));
    (dollar || underscored)
        && !name.starts_with("__v_")
        && !name.starts_with("__is")
        && !VUE_PUBLIC.contains(&name)
}

fn identifiers(message: &str) -> impl Iterator<Item = &str> {
    message
        .split(|character: char| {
            !(character.is_ascii_alphanumeric() || matches!(character, '_' | '$'))
        })
        .filter(|token| !token.is_empty())
}

/// Check the observed messages of one case against its sources and the
/// remaining record.
pub(super) fn check(root: &Path, fixtures: &Path, name: &str, case: &Case, actual: &[Diagnostic]) {
    let sources: Vec<String> = case
        .inputs
        .iter()
        .filter_map(|input| std::fs::read(fixtures.join(&input.source)).ok())
        .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
        .collect();
    let printed: BTreeSet<&str> = actual
        .iter()
        .flat_map(|diagnostic| identifiers(&diagnostic.message))
        .filter(|identifier| generated(identifier))
        .filter(|identifier| {
            !sources
                .iter()
                .any(|source| identifiers(source).any(|authored| authored == *identifier))
        })
        .collect();
    let bytes = std::fs::read(root.join(REMAINING)).unwrap();
    assert_eq!(digest(&bytes), REMAINING_SHA256);
    let record: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["schema"], "vize.generatedDisplayNamesRemaining.v1");
    let remaining: BTreeSet<&str> = record["cases"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["pack"] == name && row["case"] == case.id)
        .map(|row| {
            row["names"]
                .as_array()
                .unwrap()
                .iter()
                .map(|name| name.as_str().unwrap())
                .collect()
        })
        .unwrap_or_default();
    assert_eq!(
        printed, remaining,
        "{name}/{}: diagnostics must print authored or public Vue names only; \
         the remaining record lists exactly the generated names still printed",
        case.id
    );
}

#[test]
fn generated_spellings_are_told_apart_from_public_and_authored_ones() {
    let names: Vec<&str> = identifiers(
        "Type '$ComponentInstance & __vizeRawProps' is not '$props', '__v_isVNode', '__name', '__0' or 'Props_1'.",
    )
    .filter(|identifier| generated(identifier))
    .collect();
    assert_eq!(names, ["$ComponentInstance", "__vizeRawProps"]);
}
