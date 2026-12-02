use super::{Callee, add, duplicate, fixture, rejected, remove};
use vize_l0::Allocator;
use vize_l3::operand::OperandRole;

#[test]
fn missing_and_duplicate_children_fail_on_direct_resolved_and_runtime_headers() {
    for kind in [Callee::Direct, Callee::Resolved, Callee::Runtime] {
        for duplicate_policy in [false, true] {
            let output = Allocator::default();
            let mut lowered = fixture(&output, kind);
            if duplicate_policy {
                duplicate(&mut lowered.l3ir, OperandRole::ComponentChildren);
            } else {
                remove(&mut lowered.l3ir, OperandRole::ComponentChildren);
            }
            rejected(
                &lowered.l3ir,
                if duplicate_policy {
                    "component header op#0 requires exactly one component-children operand (found 2)"
                } else {
                    "component header op#0 requires exactly one component-children operand (found 0)"
                },
            );
        }
    }
}

#[test]
fn contradictory_children_and_duplicate_resolution_tokens_are_not_silently_selected() {
    let output = Allocator::default();
    let mut lowered = fixture(&output, Callee::Resolved);
    add(&mut lowered.l3ir, OperandRole::ComponentChildren, "array");
    rejected(
        &lowered.l3ir,
        "component header op#0 requires exactly one component-children operand (found 2)",
    );
    for other in ["resolved-asset", "runtime-fragment"] {
        let output = Allocator::default();
        let mut lowered = fixture(&output, Callee::Resolved);
        add(&mut lowered.l3ir, OperandRole::ComponentResolution, other);
        rejected(
            &lowered.l3ir,
            "component header op#0 requires exactly one component-resolution operand (found 2)",
        );
    }
}

#[test]
fn resolved_assets_require_exactly_one_tag_and_runtime_fragment_forbids_a_tag() {
    for extra in [false, true] {
        let output = Allocator::default();
        let mut lowered = fixture(&output, Callee::Resolved);
        if extra {
            duplicate(&mut lowered.l3ir, OperandRole::Tag);
        } else {
            remove(&mut lowered.l3ir, OperandRole::Tag);
        }
        rejected(
            &lowered.l3ir,
            if extra {
                "resolved-asset header op#0 requires exactly one tag operand (found 2)"
            } else {
                "resolved-asset header op#0 requires exactly one tag operand (found 0)"
            },
        );
    }
    let output = Allocator::default();
    let mut lowered = fixture(&output, Callee::Runtime);
    add(&mut lowered.l3ir, OperandRole::Tag, "Fragment");
    rejected(
        &lowered.l3ir,
        "runtime-fragment header op#0 must not have tag operands",
    );
}

#[test]
fn direct_resolution_and_selector_roles_cannot_describe_the_same_header() {
    for (role, value, expected) in [
        (
            OperandRole::ComponentResolution,
            "resolved-asset",
            "direct callee header op#0 must not have component-resolution operands",
        ),
        (
            OperandRole::Tag,
            "Chosen",
            "direct callee header op#0 must not have tag operands",
        ),
        (
            OperandRole::ComponentAttributeSelector,
            "0",
            "explicit callee header op#0 must not have framework-selector operands",
        ),
    ] {
        let output = Allocator::default();
        let mut lowered = fixture(&output, Callee::Direct);
        add(&mut lowered.l3ir, role, value);
        rejected(&lowered.l3ir, expected);
    }
    for kind in [Callee::Resolved, Callee::Runtime] {
        let output = Allocator::default();
        let mut lowered = fixture(&output, kind);
        add(
            &mut lowered.l3ir,
            OperandRole::ComponentBindingSelector,
            "0",
        );
        rejected(
            &lowered.l3ir,
            "explicit callee header op#0 must not have framework-selector operands",
        );
    }
}

#[test]
fn children_policy_without_its_explicit_callee_role_is_rejected() {
    let output = Allocator::default();
    let mut lowered = fixture(&output, Callee::Legacy);
    add(&mut lowered.l3ir, OperandRole::ComponentChildren, "slots");
    rejected(
        &lowered.l3ir,
        "component header op#0 has children policy without direct callee or explicit resolution",
    );
}

#[test]
fn removing_resolution_never_infers_a_role_from_presence_or_absence_of_a_tag() {
    for kind in [Callee::Resolved, Callee::Runtime] {
        let output = Allocator::default();
        let mut lowered = fixture(&output, kind);
        remove(&mut lowered.l3ir, OperandRole::ComponentResolution);
        rejected(
            &lowered.l3ir,
            "component header op#0 has children policy without direct callee or explicit resolution",
        );
    }
}
