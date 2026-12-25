//! Closed successors preserve historical modules and admit only raw setup call receivers.

pub(crate) fn snapshot(id: &str) -> &str {
    match id {
        "c1d-type-props-with-defaults-required-flags-671" => "with-defaults-capture-14447",
        "c6-bare-static-then-dynamic-219f599" => "style-bare-before-binding-14742",
        "c6-bare-dynamic-then-static-219f599" => "style-binding-before-bare-14742",
        "c6-case-16-6208" => "vapor-factory-setup-call-receivers",
        "c6-case-1-6217" => "vapor-history-setup-call-receivers",
        id => id,
    }
}

pub(crate) fn require_outcomes(
    errors: serde_json::Value,
    failed_snapshots: &[vize_shared_lib::String],
) {
    assert!(
        failed_snapshots.is_empty(),
        "snapshot IDs: {failed_snapshots:?}"
    );
    assert!(
        errors.as_object().is_some_and(|rows| rows.is_empty()),
        "observed error counts differ: {errors}"
    );
}

#[test]
fn setup_receiver_successors_preserve_every_unrelated_snapshot_byte() {
    let old_signature = "function render(_ctx, $props, $emit, $attrs, $slots) {";
    let new_signature = "function render(_ctx, $props, $emit, $attrs, $slots, $setup = _ctx) {";
    for (before, after, callee, count, signature_changes) in [
        (
            include_str!(
                "../../src/compile/tests/snapshots/vize_compiler_sfc__compile__tests__vapor__script_setup_sfc_vapor_typed_inline_handler_is_the_handler.snap"
            ),
            include_str!(
                "../../src/compile/tests/snapshots/vize_compiler_sfc__compile__tests__vapor__vapor-typed-handler-setup-receivers.snap"
            ),
            "emit",
            2,
            true,
        ),
        (
            include_str!("../snapshots/compile_history__c6-case-16-6208.snap"),
            include_str!("../snapshots/compile_history__vapor-factory-setup-call-receivers.snap"),
            "makeHandler",
            1,
            true,
        ),
        (
            include_str!("../snapshots/compile_history__c6-case-1-6217.snap"),
            include_str!("../snapshots/compile_history__vapor-history-setup-call-receivers.snap"),
            "snapshot",
            1,
            false,
        ),
    ] {
        // A module whose handlers already admit `$setup` keeps its signature.
        let (old_signature, new_signature) = if signature_changes {
            (old_signature, new_signature)
        } else {
            (new_signature, new_signature)
        };
        let old_call = format!("_ctx.{callee}(");
        let new_call = format!("$setup.{callee}(");
        assert_eq!(before.matches(old_signature).count(), 1);
        assert_eq!(after.matches(new_signature).count(), 1);
        assert_eq!(before.matches(&old_call).count(), count);
        assert_eq!(after.matches(&new_call).count(), count);
        assert_eq!(
            after,
            before
                .replace(old_signature, new_signature)
                .replace(&old_call, &new_call)
        );
        assert_eq!(
            before,
            after
                .replace(new_signature, old_signature)
                .replace(&new_call, &old_call)
        );
    }
}
