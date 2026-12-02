//! Mutation and invocation controls for the independent neutral-use model.

use std::cell::{Cell, RefCell};

use crate::l3_reference::program::OpKind;

use super::uses::{self, Property, PropertyValue, SlotArgument, SlotObject, Value};

#[test]
fn direct_callee_is_not_resolved_or_replaced_and_precedes_props_and_children() {
    let events = RefCell::new(Vec::new());
    let result = uses::component_arguments(
        || {
            events.borrow_mut().push("callee");
            Ok::<_, &str>(Value::Scalar(0))
        },
        || {
            events.borrow_mut().push("props");
            Ok("authored is")
        },
        || {
            events.borrow_mut().push("children");
            Ok("children")
        },
    );
    assert_eq!(result, Ok((Value::Scalar(0), "authored is", "children")));
    assert_eq!(*events.borrow(), ["callee", "props", "children"]);
    events.borrow_mut().clear();
    let result = uses::component_arguments(
        || {
            events.borrow_mut().push("callee");
            Err::<Value, _>("throw")
        },
        || {
            events.borrow_mut().push("props");
            Ok(())
        },
        || {
            events.borrow_mut().push("children");
            Ok(())
        },
    );
    assert_eq!(result, Err("throw"));
    assert_eq!(*events.borrow(), ["callee"]);
}

#[test]
fn identifier_fallback_reads_the_later_binding_on_every_default_invocation() {
    let value = Cell::new(Value::Scalar(1));
    let reads = Cell::new(0);
    let read = || {
        reads.set(reads.get() + 1);
        Ok::<_, &str>(value.get())
    };
    let argument = uses::probe(OpKind::SlotProbeLate, read).unwrap();
    assert_eq!(argument, SlotArgument::ReadLate);
    assert_eq!(reads.get(), 1);
    value.set(Value::Scalar(2));
    assert_eq!(argument.default_value(read), Ok(Some(Value::Scalar(2))));
    value.set(Value::Scalar(3));
    assert_eq!(argument.default_value(read), Ok(Some(Value::Scalar(3))));
    assert_eq!(reads.get(), 3);
}

#[test]
fn call_fallback_captures_once_including_vnodes_and_never_rereads_the_call() {
    for kind in [OpKind::SlotProbeOnce, OpKind::RenderSlotProbeOnce] {
        let reads = Cell::new(0);
        let read = || {
            reads.set(reads.get() + 1);
            Ok::<_, &str>(Value::VNode(reads.get()))
        };
        let argument = uses::probe(kind, read).unwrap();
        assert_eq!(argument, SlotArgument::Captured(Value::VNode(1)));
        assert_eq!(argument.default_value(read), Ok(Some(Value::VNode(1))));
        assert_eq!(argument.default_value(read), Ok(Some(Value::VNode(1))));
        assert_eq!(reads.get(), 1);
    }
}

#[test]
fn slot_values_are_forwarded_with_original_identity_and_identifier_true_arm_rereads() {
    for value in [Value::Function(7), Value::Object(8)] {
        for (kind, expected_reads) in [(OpKind::SlotProbeLate, 2), (OpKind::SlotProbeOnce, 1)] {
            let reads = Cell::new(0);
            let read = || {
                reads.set(reads.get() + 1);
                Ok::<_, &str>(value)
            };
            let argument = uses::probe(kind, read).unwrap();
            assert_eq!(argument, SlotArgument::Forwarded(value));
            assert_eq!(argument.default_value(read), Ok(None));
            assert_eq!(reads.get(), expected_reads);
        }
    }
}

#[test]
fn retained_function_is_an_unchanged_default_value_without_calling_its_body() {
    let evaluations = Cell::new(0);
    let invocations = Cell::new(0);
    let body = |arguments: &[u32]| {
        invocations.set(invocations.get() + 1);
        arguments.to_vec()
    };
    let property = uses::default_slot_value(|| {
        evaluations.set(evaluations.get() + 1);
        Ok::<_, &str>(Value::Function(42))
    })
    .unwrap();
    assert_eq!(
        property,
        Property {
            key: "default",
            value: PropertyValue::Data(Value::Function(42))
        }
    );
    assert_eq!((evaluations.get(), invocations.get()), (1, 0));
    assert_eq!(body(&[2, 3]), [2, 3]);
    assert_eq!(body(&[9]), [9]);
    assert_eq!((evaluations.get(), invocations.get()), (1, 2));
}

#[test]
fn property_sequence_preserves_unread_getter_and_overrides_the_lazy_default() {
    let events = RefCell::new(Vec::new());
    let mut slots = SlotObject::default();
    slots.install([Property {
        key: "default",
        value: PropertyValue::Data(Value::Function(1)),
    }]);
    slots.install([("named", 7), ("default", 8)].map(|(key, getter)| {
        events.borrow_mut().push(key);
        Property {
            key,
            value: PropertyValue::Getter(getter),
        }
    }));
    assert_eq!(*events.borrow(), ["named", "default"]);
    assert_eq!(slots.keys(), ["default", "named"]);
    let reads = Cell::new(0);
    let getter = |id| {
        reads.set(reads.get() + 1);
        Value::Function(id)
    };
    assert_eq!(slots.read("default", getter), Some(Value::Function(8)));
    assert_eq!(slots.read("default", getter), Some(Value::Function(8)));
    assert_eq!(reads.get(), 2);
}

#[test]
fn retained_call_regions_can_be_skipped_or_repeated_by_the_original_host() {
    for count in [0, 2] {
        let events = RefCell::new(Vec::new());
        let result = uses::probe(OpKind::RenderSlotProbeOnce, || {
            events.borrow_mut().push("host");
            for _ in 0..count {
                events.borrow_mut().push("region");
            }
            Ok::<_, &str>(Value::Scalar(count))
        });
        assert_eq!(result, Ok(SlotArgument::Captured(Value::Scalar(count))));
        let expected = match count {
            0 => vec!["host"],
            _ => vec!["host", "region", "region"],
        };
        assert_eq!(*events.borrow(), expected);
    }
}
