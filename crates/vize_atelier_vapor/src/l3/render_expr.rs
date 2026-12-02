//! Preserve the unsupported host operation and authored span at the bridge.

use super::VaporL3BridgeStatus;
use vize_carton::cstr;
use vize_l0::Span;

pub(super) fn refused<'a>(span: Span) -> VaporL3BridgeStatus<'a> {
    VaporL3BridgeStatus::Rejected(std::vec![cstr!(
        "Native Vapor does not support ui.render-expr @{}:{}",
        span.start,
        span.end
    )])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unsupported_host_is_rejected_with_its_exact_mnemonic_and_span() {
        let VaporL3BridgeStatus::Rejected(messages) = refused(Span::new(12, 43)) else {
            panic!("unsupported host admitted or selected a fallback");
        };
        assert_eq!(
            messages,
            ["Native Vapor does not support ui.render-expr @12:43"]
        );
    }

    #[test]
    fn native_admission_returns_the_typed_host_refusal() {
        use crate::l3::{AdmissionFailure, native::NativeArtifact, retained::Retained};
        use vize_l0::Allocator;
        use vize_l2::{
            artifact::Builder,
            expr::{ExprRef, JsExpr},
        };
        let arena = Allocator::default();
        let source = "f(<A/>)";
        let whole = Span::new(0, source.len() as u32);
        let host = ExprRef::Js(JsExpr::parse_render_in(&arena, source, whole).unwrap());
        let mut builder = Builder::new(&arena, source).unwrap();
        builder
            .region()
            .render_expr(host, whole, |regions, _| {
                regions.region(Span::new(2, 6), |_, _| {}).unwrap();
            })
            .unwrap();
        let artifact = builder.finish().unwrap();
        let retained = Retained::collect(&arena, artifact.root());
        let lowered = vize_l2_to_l3::lower(&arena, artifact.root());
        assert!(
            matches!(NativeArtifact::admit(&lowered, &retained, &[], source),
            Err(AdmissionFailure::UnsupportedRenderExpression { span }) if span == whole)
        );
    }
    #[test]
    fn new_zero_root_slot_roles_keep_the_existing_typed_native_host_refusal() {
        use crate::l3::{AdmissionFailure, native::NativeArtifact, retained::Retained};
        use vize_l0::Allocator;
        use vize_l2::{
            artifact::Builder,
            expr::{ExprRef, JsExpr},
        };
        for (source, object) in [
            ("() => value", false),
            ("{ get head() { return value; } }", true),
        ] {
            let arena = Allocator::default();
            let whole = Span::new(0, source.len() as u32);
            let host = ExprRef::Js(JsExpr::parse_render_in(&arena, source, whole).unwrap());
            let mut builder = Builder::new(&arena, source).unwrap();
            if object {
                builder
                    .slot_object_properties(host, whole, |_, _| {})
                    .unwrap();
            } else {
                builder.default_slot_value(host, whole, |_, _| {}).unwrap();
            }
            let artifact = builder.finish().unwrap();
            let retained = Retained::collect(&arena, artifact.root());
            let lowered = vize_l2_to_l3::lower(&arena, artifact.root());
            assert!(
                matches!(NativeArtifact::admit(&lowered, &retained, &[], source),
                Err(AdmissionFailure::UnsupportedRenderExpression { span }) if span == whole)
            );
            let VaporL3BridgeStatus::Rejected(messages) = refused(whole) else {
                panic!("typed refusal bridge");
            };
            assert_eq!(
                messages,
                [vize_carton::cstr!(
                    "Native Vapor does not support ui.render-expr @0:{}",
                    whole.end
                )]
            );
        }
    }
}
