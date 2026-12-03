//! Frozen emission/anchor contracts before branch-local target preparation.

use super::*;
use crate::virtual_ts::{TextBuf, template_binding_access::TemplateBindingAccess};
use vize_croquis::{ScopeId, TemplateExpressionKind};

fn emit(target: NativePropTarget) -> (TextBuf, Vec<VizeMapping>) {
    let binding = NativePropBinding {
        target,
        name_start: 2,
        name_end: 5,
    };
    let expression = TemplateExpression {
        content: "key".into(),
        kind: TemplateExpressionKind::VBind,
        start: 10,
        end: 13,
        scope_id: ScopeId::ROOT,
        vif_guard: None,
    };
    let access = TemplateBindingAccess::from_props(["default".into()].into_iter().collect());
    let target = binding.dynamic_key_target();
    let rewritten = target.and_then(|(name, _)| {
        crate::virtual_ts::expressions::rewrite_reserved_template_binding(name, &access)
    });
    let mut text = TextBuf::default();
    let mut mappings = Vec::new();
    generate_native_prop_statement(
        &mut text,
        &mut mappings,
        &expression,
        &binding,
        (
            "key",
            0,
            3,
            false,
            false,
            false,
            None,
            target.map(|(name, vnode)| (rewritten.as_deref().unwrap_or(name), vnode)),
        ),
        100,
        "",
    );
    (text, mappings)
}

#[test]
fn reserved_dynamic_key_target_preserves_complete_statement_and_name_anchors() {
    let (text, mappings) = emit(NativePropTarget::ComponentKey {
        dynamic_target: Some(("default".into(), "__VNode".into())),
    });
    assert_eq!(
        text.as_str(),
        concat!(
            "const __vize_native_prop_check_10 = (undefined as unknown as (props: ",
            "[typeof props[\"default\"] extends ((...args: any[]) => any) | ",
            "(abstract new (...args: any[]) => any) ? never : ",
            "Extract<typeof props[\"default\"], unknown extends __VNode ? never : __VNode>] ",
            "extends [never] ? Pick<$PublicComponentInputProps, \"key\"> : unknown) => void)",
            "({ key: (key) });\nvoid __vize_native_prop_check_10; // VBind\n",
        )
    );
    assert_eq!(mappings.len(), 1);
    assert_eq!(mappings[0].src_range, 102..105);
    assert_eq!(mappings[0].sub_spans.len(), 5);
    let anchor = mappings[0]
        .sub_spans
        .iter()
        .find(|span| text.get(span.gen_range.clone()) == Some("key:"))
        .unwrap();
    assert_eq!(anchor.src_range, 102..105);
    assert_eq!(
        mappings[0].sub_spans[1].src_range,
        110..113,
        "value ownership stays distinct from the synthetic property anchor"
    );
}

#[test]
fn constructor_key_without_dynamic_context_keeps_optional_pick_statement() {
    let (text, mappings) = emit(NativePropTarget::ComponentKey {
        dynamic_target: None,
    });
    assert_eq!(
        text.as_str(),
        concat!(
            "const __vize_native_prop_check_10 = (undefined as unknown as ",
            "(props: Pick<$PublicComponentInputProps, \"key\">) => void)",
            "({ key: (key) });\nvoid __vize_native_prop_check_10; // VBind\n",
        )
    );
    assert_eq!(mappings[0].sub_spans.len(), 5);
}

#[test]
fn native_property_keeps_complete_statement_under_reserved_template_context() {
    let (text, mappings) = emit(NativePropTarget::Property {
        tag: "div".into(),
        name: "id".into(),
    });
    assert_eq!(
        text.as_str(),
        concat!(
            "const __vize_native_prop_check_10: ",
            "$NativeElementProp<$NativeElement<\"div\">, \"id\"> = (key);\n",
            "void __vize_native_prop_check_10; // VBind\n",
        )
    );
    assert_eq!(mappings[0].sub_spans.len(), 3);
    assert_eq!(mappings[0].src_range, 102..105);
}
