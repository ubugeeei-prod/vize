use super::*;
use vize_l2::op::BindingOp;

#[test]
fn whole_untyped_functions_and_object_property_sequences_retain_every_authored_effect() {
    let arena = Allocator::default();
    for (value, object, roots) in [
        (
            "function named({x}, ...rest) { tap(this, arguments, new.target, named); return x; }",
            false,
            0,
        ),
        (
            "(first, second) => { record(first); return <i>{second}</i>; }",
            false,
            1,
        ),
        (
            "{ get head() { record(); return make(); }, [key()]: value, ...spread }",
            true,
            0,
        ),
        (
            "{ get head() { return <i/>; }, [key()]: () => <b/>, ...spread }",
            true,
            2,
        ),
    ] {
        for tag in ["Free", "types.KeepAlive"] {
            let def = lower(
                &arena,
                &vize_l0::cstr!("const A = <{tag}>{{{value}}}</{tag}>;"),
            );
            let [child] = component(&def).children.ops.as_slice() else {
                panic!("retained slot");
            };
            let host = match child {
                Op::DefaultSlotValue(host) if !object => host,
                Op::SlotObjectProperties(host) if object => host,
                _ => panic!("explicit retained role"),
            };
            assert_eq!(host.expression.source(), value);
            assert_eq!(host.regions.len(), roots);
        }
    }
}

#[test]
fn selected_last_inline_slots_properties_follow_ordinary_children_without_old_binding() {
    let arena = Allocator::default();
    let value = "{ get head() { record(); return value; }, [key()]: () => <b/>, ...spread }";
    let def = lower(
        &arena,
        &vize_l0::cstr!(
            "const A = <Free v-slots={{ignored()}} id={{read()}} vSlots={{{value}}}>{{child()}}</Free>;"
        ),
    );
    let owner = component(&def);
    assert_eq!(owner.bindings.len(), 1);
    assert!(matches!(owner.bindings.first(), Some(BindingOp::Bind(_))));
    let [Op::ChildValue(child), Op::SlotObjectProperties(properties)] =
        owner.children.ops.as_slice()
    else {
        panic!("ordinary child then exact properties");
    };
    assert_eq!(child.expression.source(), "child()");
    assert_eq!(properties.expression.source(), value);
    assert_eq!(properties.regions.len(), 1);
    assert_eq!(def.op_count, 5);
    let cleared = lower(
        &arena,
        "const A = <Free v-slots={unused()} vSlots>{slots}</Free>;",
    );
    assert!(component(&cleared).bindings.is_empty());
    assert!(matches!(
        component(&cleared).children.ops.as_slice(),
        [Op::SlotProbeLate(_)]
    ));
}

#[test]
fn array_policy_discards_external_slots_and_does_not_probe_the_ordinary_child() {
    let arena = Allocator::default();
    let def = lower(
        &arena,
        "const A = <types.KeepAlive id={read()} v-slots={ignored(<b/>)}>{call()}</types.KeepAlive>;",
    );
    let owner = component(&def);
    assert_eq!(owner.bindings.len(), 1);
    assert!(matches!(owner.children.ops.as_slice(), [Op::ChildValue(_)]));
    assert_eq!(def.op_count, 4);
    let value = lower(
        &arena,
        "const A = <KeepAlive v-slots={ignored()}>{() => <i/>}</KeepAlive>;",
    );
    assert!(matches!(
        component(&value).children.ops.as_slice(),
        [Op::RenderExpr(_)]
    ));
}

#[test]
fn previously_accepted_typed_slots_and_map_callbacks_keep_the_existing_erasure_route() {
    let arena = Allocator::default();
    for source in [
        "const A = <Free>{(item: Item) => <i>{item}</i>}</Free>;",
        "const A = <Free> {(item: Item) => <i>{item}</i>}</Free>;",
        "const A = <Free>\u{a0}{(item: Item) => <i>{item}</i>}</Free>;",
        "const A = <Free>{{ head: (item: Item) => <i>{item}</i> }}</Free>;",
        "const A = <Free v-slots={{ head: (item: Item) => <i>{item}</i> }}/>;",
    ] {
        let def = lower(&arena, source);
        let owner = component(&def);
        assert!(matches!(owner.children.ops.as_slice(), [Op::Element(_)]));
    }
    let def = lower(
        &arena,
        "const A = <Free>{rows.map((item: Item) => <i>{item}</i>)}</Free>;",
    );
    assert!(matches!(
        component(&def).children.ops.as_slice(),
        [Op::For(_)]
    ));
}
