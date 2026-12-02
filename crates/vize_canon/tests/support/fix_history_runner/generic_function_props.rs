//! #13021's previously unexecuted strict packet gains both real functional rows.
//! The independent vue-tsc packet and original four-row history stay separate.
use super::super::fix_history_contract::{Case, Diagnostic, Pack};
use super::super::fix_history_observation::digest;
use std::path::Path;

pub(super) fn expected(fixtures: &Path, frozen_pack: &[u8], case: &Case) -> Vec<Diagnostic> {
    assert_eq!(case.id, "reported-strict");
    assert_eq!(
        digest(frozen_pack),
        "c749f3fbc0a338e6f72a12b5686547962e8e7cd68a9d653626c63543b7a10bb6"
    );
    for (name, hash) in [
        (
            "reported/tsconfig.strict.json.txt",
            "f5cd675998737d23a36eae24ef34ea1554ddf857638c76318cdba4014f7b551f",
        ),
        (
            "reported/src/libs.ts.txt",
            "6ab74c4afe8577dc5cc3685e4d421956ad4d3d474abb36e88b3db6d4497f0be7",
        ),
        (
            "reported/src/App.vue.txt",
            "f2ce77e4bcdabdb187a94d11ab49eb31d1f591d0995df2fe525a871e7f637024",
        ),
        (
            "strict-vue-tsc-3.3.14.txt",
            "b9f4e6487d257dae41c345e663f935c6406e290475bb247506bf07ee7d228a15",
        ),
        (
            "strict-functional-props-current.json",
            "ed0fdc1075d00ddebcd3f460767b0aaf816b1d8c6bca6e35e8d539d0eda18702",
        ),
    ] {
        let bytes = std::fs::read(fixtures.join(name)).expect("the complete pinned input exists");
        assert_eq!(digest(&bytes), hash, "the complete {name} stays frozen");
    }
    let bytes = std::fs::read(fixtures.join("strict-functional-props-current.json"))
        .expect("the independent functional-prop successor exists");
    let current: Pack = serde_json::from_slice(&bytes).expect("the successor is a complete packet");
    assert_eq!(
        current.source_revision,
        "e8283d82e53a2f038c8fc780035c83a572152012"
    );
    assert_eq!(current.cases.len(), 1);
    let selected = current
        .cases
        .into_iter()
        .next()
        .expect("the strict case exists");
    assert_eq!(selected.id, case.id);
    assert_eq!(
        selected
            .inputs
            .iter()
            .map(|i| (&i.file, &i.source))
            .collect::<Vec<_>>(),
        case.inputs
            .iter()
            .map(|i| (&i.file, &i.source))
            .collect::<Vec<_>>()
    );
    assert_eq!(case.diagnostics.len(), 4);
    assert_eq!(selected.diagnostics.len(), 6);
    assert_eq!(
        [0, 1, 3, 4].map(|i| &selected.diagnostics[i]).as_slice(),
        case.diagnostics.iter().collect::<Vec<_>>().as_slice(),
        "all four historical diagnostics remain exact and ordered"
    );
    selected.diagnostics
}
