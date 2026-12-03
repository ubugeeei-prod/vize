//! Old vue-tsc library declarations must retain the configured unknown-props policy.

use crate::support::fix_history_runner::{check_pack, native_fixture_runtime_disabled};

#[test]
fn old_library_generic_props_follow_the_unknown_props_policy() {
    assert!(
        !native_fixture_runtime_disabled(),
        "the old-library policy regression requires the native checker",
    );
    check_pack(
        "library-generic-props-fallback-13021",
        "library_generic_props_fallback::old_library_generic_props_follow_the_unknown_props_policy",
        "f06d427619f943bf1192cfafbae65de537e464d0",
        Some(13021),
        &[
            "loose-fallthrough-valid",
            "declared-generic-prop-stays-inferred",
            "reported-default-loose",
            "reported-strict",
        ],
    );
}

#[test]
fn real_vue_library_generic_props_follow_the_unknown_props_policy() {
    assert!(
        !native_fixture_runtime_disabled(),
        "the real-Vue policy successor requires the native checker",
    );
    check_pack(
        "library-generic-props-real-vue-13021",
        "library_generic_props_fallback::real_vue_library_generic_props_follow_the_unknown_props_policy",
        "cfb407193809dade9ff86b940d40c2e9520af91a",
        Some(13021),
        &[
            "loose-fallthrough-valid",
            "declared-generic-prop-stays-inferred",
            "reported-default-loose",
            "reported-strict",
        ],
    );
}
