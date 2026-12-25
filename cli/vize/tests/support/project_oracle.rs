//! The 48 pinned tsconfig command packets preserve stdout and stderr on
//! 7.1.2. Only the 15 broken no-emit checks change the native diagnostic exit.
use serde_json::Value;
use std::path::Path;

pub(crate) fn diagnostic_exit(native: &Path) -> i32 {
    davinci_test_support::native_exit::project_diagnostic_exit(
        native,
        "VIZE_TSCONFIG_TYPES_CAPTURE",
    )
    .unwrap()
}

pub(crate) fn expected(packet: &Value, phase: &str, exit: i32) -> Value {
    let mut expected = packet.clone();
    assert_eq!(expected["exitCode"], i32::from(phase == "broken"));
    if phase == "broken" {
        assert_ne!(expected["stdout"], "");
        expected["exitCode"] = exit.into();
    }
    expected
}
