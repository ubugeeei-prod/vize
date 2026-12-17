//! Authored-display successors; authored packs and diagnostics stay frozen.
//!
//! A component's whole-props check prints the child's props and Vue's public
//! attrs instead of the generated aliases it used to name, a Vue 2.7 listener
//! mismatch prints the listener's own signature, a required TSX prop's wrong
//! value names its declared type without the optional `undefined`, a name a
//! strict template cannot resolve is missing on the component instance, not
//! on a generated context type, a component's instance and component value
//! print under names taken from its file, its slots contract under the name
//! the component exports it as, `Slots`, a property an Options API `this`
//! lacks is missing on the component instance, `withDefaults` props omit
//! their defaulted keys through Vue's `MappedOmit`, an elaboration into a
//! component's private members names the component type that holds them, a
//! failed component input check names the props it found, and a fallthrough
//! spread value the root element rejects is reported by the attribute's own
//! type. Each record lists every message that changed, by pack, case and
//! diagnostic index, with its text before and after, applied in order. Files,
//! positions, codes and order stay frozen.
use super::super::fix_history_contract::{Case, Diagnostic};
use super::super::fix_history_observation::digest;
use std::path::Path;

/// Path, digest and schema of each record, in the order they apply.
const RECORDS: [(&str, &str, &str); 11] = [
    (
        "tests/_fixtures/tooling/authored-prop-types-fix-history/record.json",
        "cf476bae1ad41e249500ebec4026d91d5be57271f3e15badf25baf9d895418c4",
        "vize.authoredPropTypesFixHistory.v1",
    ),
    (
        "tests/_fixtures/tooling/authored-listener-types-fix-history/record.json",
        "063cd4a2b2e37feeeda22dd071b1357a2083fdf0bf866831ec3f585a3b2460fd",
        "vize.authoredListenerTypesFixHistory.v1",
    ),
    (
        "tests/_fixtures/tooling/tsx-prop-values-fix-history/record.json",
        "81f836ed025c0d28da53e269fa852c71d84f191d0b7f227e9326314304f0533a",
        "vize.tsxPropValuesFixHistory.v1",
    ),
    (
        "tests/_fixtures/tooling/template-context-display-names-fix-history/record.json",
        "c0cd30816c37ef47e45872106c1181607ecfdacc935f2327dfc4aa183457abea",
        "vize.templateContextDisplayNamesFixHistory.v1",
    ),
    (
        "tests/_fixtures/tooling/component-display-names-fix-history/record.json",
        "489e37c5027e5fc9b31fb43b4506435ccf5fadda4155ab8ead435e6ffe51ae6b",
        "vize.componentDisplayNamesFixHistory.v1",
    ),
    (
        "tests/_fixtures/tooling/slots-display-name-fix-history/record.json",
        "484c95e342f7e82834b40865e26d49ada2efe53608412e0d2237e96e4ffc027b",
        "vize.slotsDisplayNameFixHistory.v1",
    ),
    (
        "tests/_fixtures/tooling/options-this-display-name-fix-history/record.json",
        "38ea4ea27159a41df7ea23fd955c957fee7b6a02250fc45f0962ebd76b0c2793",
        "vize.optionsThisDisplayNameFixHistory.v1",
    ),
    (
        "tests/_fixtures/tooling/with-defaults-display-name-fix-history/record.json",
        "0ddf846ae7b305062a5a39951e621fef1bdcf77955cd6b4895dbf081ba88afc7",
        "vize.withDefaultsDisplayNameFixHistory.v1",
    ),
    (
        "tests/_fixtures/tooling/component-member-display-fix-history/record.json",
        "ffd93b341a91d5ce0130a8406defc0d40b7281eec6747d580fc7f29f64085fd2",
        "vize.componentMemberDisplayFixHistory.v1",
    ),
    (
        "tests/_fixtures/tooling/component-input-props-display-fix-history/record.json",
        "881288440a0686925baeaed6627c4a1b8477069e68e3a52b7823e9a9fe8f8c78",
        "vize.componentInputPropsDisplayFixHistory.v1",
    ),
    (
        "tests/_fixtures/tooling/fallthrough-spread-display-fix-history/record.json",
        "1368e3a818c95b429ee3715edfa36cf73722a7abfcc52121c314ff59ebb7eac0",
        "vize.fallthroughSpreadDisplayFixHistory.v1",
    ),
];

pub(super) fn expected(
    root: &Path,
    name: &str,
    frozen_pack: &[u8],
    case: &Case,
    previous: Vec<Diagnostic>,
) -> Vec<Diagnostic> {
    let mut current = previous;
    for (path, sha256, schema) in RECORDS {
        let bytes = std::fs::read(root.join(path)).unwrap();
        assert_eq!(digest(&bytes), sha256);
        let record: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(record["schema"], schema);
        assert_eq!(record["qualificationCredit"], false);
        if let Some(row) = record["cases"]
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["pack"] == name && row["case"] == case.id)
        {
            assert_eq!(
                digest(frozen_pack),
                row["frozenPackSha256"].as_str().unwrap()
            );
            apply(name, case, row, &mut current);
        }
    }
    current
}

fn apply(name: &str, case: &Case, row: &serde_json::Value, current: &mut [Diagnostic]) {
    for change in row["changes"].as_array().unwrap() {
        let index = usize::try_from(change["index"].as_u64().unwrap()).unwrap();
        assert_eq!(
            current[index].message,
            change["before"].as_str().unwrap(),
            "{name}/{}: only a recorded generated display may change",
            case.id
        );
        change["after"]
            .as_str()
            .unwrap()
            .clone_into(&mut current[index].message);
    }
}
