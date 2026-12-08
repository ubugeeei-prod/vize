//! Reserved-key diagnostics added by #14226. The historical corpus stays frozen.
//! Observed in Actions 46671624339/job142728547944 and independently checked
//! with vue-tsc 3.3.14 / TypeScript 6.0.3 / Vue 3.5.46 on the original inputs.
use super::super::fix_history_contract::{Case, Diagnostic};
use super::super::fix_history_observation::digest;
use std::path::Path;

pub(super) fn expected(fixtures: &Path, frozen_pack: &[u8], case: &Case) -> Vec<Diagnostic> {
    assert_eq!(
        digest(frozen_pack),
        "8c6745493fdb11f97e30ac0b28475f345e417c2b3ccf0d4dcb4b9d650482670f",
        "the complete historical key pack stays frozen"
    );
    assert_eq!(case.id, "component-keys-outside-props-and-events");
    assert_eq!(case.diagnostics, Vec::<Diagnostic>::new());
    for (name, expected) in [
        (
            "tsconfig.json.txt",
            "1c527226a15d6c5b6204ece1efc333308251f5e6c21680b355aaaf811d333047",
        ),
        (
            "Child.vue.txt",
            "7f73cdcd4f43192d8a5272891ae3d8c545c7248e9d72c09ebc05815ce53cd9d0",
        ),
        (
            "Component.vue.txt",
            "f57a7c628ec96f48dd16b4052aac6d97323921906123afd5dd24be587c9de066",
        ),
    ] {
        let bytes = std::fs::read(fixtures.join(name)).expect("the original key input exists");
        assert_eq!(
            digest(&bytes),
            expected,
            "the complete original {name} stays frozen"
        );
    }
    let bytes = std::fs::read(fixtures.join("reserved-component-keys-current.json"))
        .expect("the current key vector exists");
    assert_eq!(
        digest(&bytes),
        "7ef820c3eb33db5cac8b3011dfa03f24ffd04c0209885481daa7109670f9b277",
        "the complete current key vector stays exact"
    );
    serde_json::from_slice(&bytes).expect("the complete current key vector is valid")
}
