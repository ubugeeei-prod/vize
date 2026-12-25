//! Ordinary existing tool-route scopes, not Native retained callback parity.
use crate::support::fix_history_runner::check_pack;

#[test]
fn ordinary_classic_map_scopes_preserve_complete_batch_diagnostics() {
    check_pack(
        "jsx-classic-map-scope-control-12477",
        "fix_history_cases::jsx_classic_map_scope_control_12477::ordinary_classic_map_scopes_preserve_complete_batch_diagnostics",
        "ec062b5343ba8ce917b3c621124f6516ae05a0cb",
        Some(12477),
        &[
            "classic-parameter-and-private-name-clean",
            "classic-parameter-type-mismatch",
        ],
    );
}
