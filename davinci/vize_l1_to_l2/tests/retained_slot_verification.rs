//! Actual between-pass routes validate live retained roles rather than raw projection.

use vize_l0::{
    Allocator, Span, Vec as ArenaVec,
    pass::{PassEvent, PassObserver},
};
use vize_l1_to_l2::{
    LegacyCaps, Lowered,
    pass::{self, TransformProfile},
};
use vize_l2::{
    artifact::{Builder, L2TemplateParts},
    dump::Page,
    expr::{ExprRef, JsExpr},
    op::{ComponentCallee, Op},
    provenance::NoProvenance,
};

#[derive(Default)]
struct Seen(Vec<&'static str>);
impl PassObserver for Seen {
    fn after_pass(&mut self, event: &PassEvent<'_>) {
        self.0.push(event.desc().name);
    }
}
fn parts<'a>(arena: &'a Allocator, object: bool) -> L2TemplateParts<'a> {
    let source = if object {
        "{ get head() { return value; } }"
    } else {
        "() => value"
    };
    let whole = Span::new(0, source.len() as u32);
    let expression = ExprRef::Js(JsExpr::parse_render_in(arena, source, whole).unwrap());
    let mut builder = Builder::new(arena, source).unwrap();
    builder
        .component_callee(
            ComponentCallee::ResolvedAssetSlots("Free"),
            ArenaVec::new_in(&arena),
            whole,
            |children, _| {
                if object {
                    children
                        .slot_object_properties(expression, whole, |_, _| {})
                        .unwrap();
                } else {
                    children
                        .default_slot_value(expression, whole, |_, _| {})
                        .unwrap();
                }
            },
        )
        .unwrap();
    builder.finish().unwrap().into_parts()
}
fn lowered<'a, P>(
    arena: &'a Allocator,
    artifact: L2TemplateParts<'a, P>,
    caps: LegacyCaps,
) -> Lowered<'a, P> {
    Lowered {
        allocator: arena,
        artifact,
        op_count: 2,
        diagnostics: Vec::new(),
        consumed_expressions: Vec::new(),
        caps,
    }
}

#[test]
fn full_pass_manager_accepts_both_zero_region_live_slot_roles_and_keeps_tables_numbered() {
    for object in [false, true] {
        let arena = Allocator::default();
        let mut lowered = lowered(&arena, parts(&arena, object), LegacyCaps::VUE3);
        let mut seen = Seen::default();
        let facts =
            pass::run_transform_with_profile(&mut lowered, &mut seen, TransformProfile::DEFAULT);
        assert!(!seen.0.is_empty());
        assert!(seen.0.contains(&pass::vslot::DESC.name));
        assert!(lowered.diagnostics.is_empty());
        assert_eq!(Page::of(&lowered.artifact.root.ops).op_count(), 2);
        assert_eq!(lowered.op_count, 2);
        for (id, _) in facts.slot_facts.iter() {
            assert!(id.index() < 2);
        }
        let [Op::Component(component)] = lowered.artifact.root.ops.as_slice() else {
            panic!("component");
        };
        assert_eq!(component.children.ops.len(), 1);
        assert_eq!(
            component.children.ops.first().unwrap().mnemonic(),
            if object {
                "ui.slot-object-properties"
            } else {
                "ui.default-slot-value"
            }
        );
    }
}

#[test]
fn dom_legacy_path_verifies_live_roles_with_generic_no_provenance_parts() {
    for object in [false, true] {
        let arena = Allocator::default();
        let L2TemplateParts {
            source,
            root,
            provenance: _,
            scopes,
            texts,
            for_facts,
            if_facts,
            branch_fragments,
            loop_fragments,
            features,
        } = parts(&arena, object);
        let artifact = L2TemplateParts {
            source,
            root,
            provenance: NoProvenance,
            scopes,
            texts,
            for_facts,
            if_facts,
            branch_fragments,
            loop_fragments,
            features,
        };
        let mut lowered = lowered(&arena, artifact, LegacyCaps::VUE2);
        let mut seen = Seen::default();
        pass::run_dom_transform_with_profile(&mut lowered, &mut seen, TransformProfile::DEFAULT);
        assert_eq!(seen.0, [pass::legacy::DESC.name]);
        assert!(lowered.diagnostics.is_empty());
        assert_eq!(Page::of(&lowered.artifact.root.ops).op_count(), 2);
        assert_eq!(lowered.op_count, 2);
    }
}
