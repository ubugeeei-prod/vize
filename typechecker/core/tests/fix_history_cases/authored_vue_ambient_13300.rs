use crate::support::fix_history_runner::check_pack;

#[test]
fn authored_ambient_keeps_missing_sfc_identity_and_present_precedence() {
    check_pack(
        "authored-vue-ambient-13300",
        "fix_history_cases::authored_vue_ambient_13300::authored_ambient_keeps_missing_sfc_identity_and_present_precedence",
        "65a280aca9684d4577ad04ef75da8da05ad235ff",
        Some(13300),
        &[
            "included-authored-shim",
            "included-shim-keeps-typed-error",
            "present-sfc-keeps-physical-type",
        ],
    );
}
