use vize_ir_l1::{
    container::{Vue, vue::DescriptorOptions},
    markup::{SelectedTemplateComponent, SurfaceParseOptions},
};
use vize_ir_l2::{
    lang::js::NativeTemplateOwner,
    op::{BindingOp, OnHandlerRef, Op},
};
use vize_ir_l2_to_l3::lower;
use vize_ir_l3::{
    operand::{OperandRole, ValueKind},
    values_dump::Page,
    verify::verify,
};
use vize_shared_lib::{
    Allocator,
    config::{VueDialect, VueVersion},
    dump::{Dump, Mode, value::DumpValue},
};

#[test]
fn original_file_handler_crosses_as_a_typed_id_without_js_source_or_diagnostic_authority() {
    let arena = Allocator::default();
    let l3_arena = Allocator::default();
    let source = "<template><button @click='/*original*/ return $event'/></template>";
    let descriptor = Vue.observe_descriptor(
        &arena,
        source,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    );
    let selected = SelectedTemplateComponent::parse_in(&arena, descriptor.admitted().unwrap())
        .unwrap()
        .unwrap();
    let mut original =
        NativeTemplateOwner::new(selected).unwrap_or_else(|_| panic!("original owner"));
    {
        let mut walk = original.begin().unwrap();
        walk.child(walk.selected().children().next().unwrap())
            .unwrap();
        walk.complete().unwrap();
    }
    let output = original.finish();
    let file = output.view().unwrap().file().unwrap();
    let [Op::Element(button)] = file.artifact().root().ops.as_slice() else {
        panic!("button");
    };
    let [BindingOp::On(on)] = button.bindings.as_slice() else {
        panic!("actual event");
    };
    let id = on.handler.and_then(OnHandlerRef::body).unwrap();
    let handler = file.handler_for(on).unwrap();
    assert_eq!(
        handler
            .resolution()
            .unwrap()
            .input()
            .operand()
            .syntax()
            .comments()
            .count(),
        1
    );
    let s3 = lower(&l3_arena, file.artifact().root());
    assert_eq!(verify(&s3.l3ir), []);
    let operand = s3
        .l3ir
        .operands
        .iter()
        .find(|operand| operand.value.kind == ValueKind::NativeHandler)
        .unwrap();
    assert_eq!(operand.role, OperandRole::Value);
    assert_eq!(operand.value.native_handler, Some(id));
    assert_eq!(operand.value.text, "");
    assert_eq!(operand.value.qualifier, "");
    assert_eq!(operand.value.span, on.span);
    assert_eq!(operand.op.index(), id.node().index());
    let page = Page::of(&s3.l3ir);
    let dump = page.print_to_string(Mode::Full);
    let native_row = page.operands.iter().find(|row| row.1 == Some(1)).unwrap();
    let mut native_dump = vize_shared_lib::String::default();
    native_row.print_value(&mut native_dump).unwrap();
    assert_eq!(
        native_dump.as_str(),
        "operand=[1,\"value\",0,null,null,\"native.handler\",\"\",\"\",18,53] handler-ref=1"
    );
    assert_eq!(Page::parse(&dump).unwrap(), page);
    assert!(Page::parse(&dump.replace("handler-ref=1", "handler-ref=2")).is_err());
    assert!(Page::parse(&dump.replace(" handler-ref=1", "")).is_err());
    // Typed source carrier does not broaden the sole DOM decision policy yet.
    let analysis = vize_ir_l2_to_l3::build_dom_file_decisions(file).unwrap();
    assert!(!analysis.dom().unwrap().unsupported().is_empty());
    assert_eq!(
        core::mem::size_of::<vize_ir_l3::operand::OperandValue<'_>>(),
        48
    );
}
