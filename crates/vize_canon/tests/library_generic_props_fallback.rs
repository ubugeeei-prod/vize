//! Execute every pinned #13021 case in the canonical workspace capture binary.

use super::support::fix_history_runner::check_pack;

#[test]
fn old_library_generic_props_follow_the_unknown_props_policy() {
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
