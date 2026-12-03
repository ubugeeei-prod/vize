//! Source-factory target selection, not backend execution or completeness.

use super::{complete, lower_with_options};
use crate::lower::{BabelLoweringOptions, VaporClientTarget};
use crate::{JsxCompatMode, JsxLang, JsxOutputMode, LoweringOptions};
use vize_l0::Allocator;
use vize_l2::op::Op;

fn options(
    compat: JsxCompatMode,
    mode: JsxOutputMode,
    lane: bool,
    vapor: VaporClientTarget,
) -> LoweringOptions<'static> {
    LoweringOptions {
        compat,
        default_mode: mode,
        babel: BabelLoweringOptions {
            vdom_lane: lane,
            vapor_client: vapor,
            ..BabelLoweringOptions::default()
        },
        ..LoweringOptions::default()
    }
}

#[test]
fn both_source_producers_select_callback_policy_only_for_actual_native_client_vdom() {
    for callback in [
        "function(value) { return <i data-index={arguments[1]}>{arguments[2].length}</i>; }",
        "function(value) { return <i data-this={this}>{value}</i>; }",
        "function callback(value) { return <i data-self={callback}>{new.target}</i>; }",
        "function(value) { return <i data-arrow={(() => arguments[1])()}>{value}</i>; }",
    ] {
        let source = format!("const App = () => <ul>{{rows.map({callback})}}</ul>;");
        for compat in [JsxCompatMode::Native, JsxCompatMode::Babel] {
            for mode in [JsxOutputMode::Vdom, JsxOutputMode::Vapor] {
                for lane in [false, true] {
                    for vapor in [VaporClientTarget::Disabled, VaporClientTarget::AllVapor] {
                        let arena = Allocator::default();
                        let plain = crate::lower_source_with_options(
                            &arena,
                            arena.as_oxc(),
                            &source,
                            JsxLang::Tsx,
                            options(compat, mode, lane, vapor),
                        )
                        .0;
                        let observed = lower_with_options(
                            &arena,
                            arena.as_oxc(),
                            &source,
                            JsxLang::Tsx,
                            options(compat, mode, lane, vapor),
                        );
                        assert_eq!(complete(&plain), complete(&observed.into_output()));
                        assert_eq!(plain.roots.len(), 1);
                        assert!(plain.diagnostics.is_empty(), "{:?}", plain.diagnostics);
                        let expected = compat == JsxCompatMode::Native
                            && mode == JsxOutputMode::Vdom
                            && lane
                            && matches!(vapor, VaporClientTarget::Disabled);
                        let produced = &plain.roots.first().unwrap().l2;
                        assert_eq!(produced.as_ref().is_ok_and(|root| root.native), expected);
                        if expected {
                            let root = produced.as_ref().unwrap();
                            assert!(root.features.has_render_exprs());
                            let [Op::Element(owner)] = root.root.ops.as_slice() else {
                                panic!("ul");
                            };
                            let [Op::RenderExpr(host)] = owner.children.ops.as_slice() else {
                                panic!("retained callback");
                            };
                            assert_eq!(host.expression.source(), format!("rows.map({callback})"));
                        } else if let Ok(root) = produced {
                            // Existing projection refusals stay observable; a
                            // non-VDOM target is never selected by this policy.
                            assert!(!root.features.has_render_exprs());
                        }
                    }
                }
            }
        }
    }
}

#[test]
fn ordinary_intrinsic_and_classic_controls_keep_existing_features_and_no_naming_packet() {
    for source in [
        "const App = () => <div id='same'>text<span/></div>;",
        "const App = () => <ul>{rows.map(function(value,index) { return <i data-index={index}>{value}</i>; })}</ul>;",
        "const App = () => <ul>{rows.map(value => <i>{value}</i>)}</ul>;",
        "const App = () => <ul>{rows.map(function callback(value) { return <i data-shadow={(callback => callback.name)({name:'shadow'})}>{value}</i>; })}</ul>;",
    ] {
        let arena = Allocator::default();
        let request = crate::runtime_aliases::lower_source_for_emit::<false>(
            &arena,
            arena.as_oxc(),
            source,
            JsxLang::Tsx,
            options(
                JsxCompatMode::Native,
                JsxOutputMode::Vdom,
                true,
                VaporClientTarget::Disabled,
            ),
        );
        assert!(request.aliases.is_empty());
        assert!(request.output.roots.iter().all(|root| {
            root.l2
                .as_ref()
                .is_ok_and(|root| root.native && !root.features.has_render_exprs())
        }));
    }
}

#[test]
fn explicit_vapor_prologue_preserves_old_route_and_vdom_prologue_selects_new_policy() {
    let source = "function Vapor() { 'use vue:vapor'; return <ul>{rows.map(function(value) { return <i>{arguments[1]}</i>; })}</ul>; } function Vdom() { 'use vue:vdom'; return <ul>{rows.map(function(value) { return <i>{arguments[1]}</i>; })}</ul>; }";
    let arena = Allocator::default();
    let output = lower_with_options(
        &arena,
        arena.as_oxc(),
        source,
        JsxLang::Jsx,
        options(
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
            true,
            VaporClientTarget::SelectedVapor,
        ),
    )
    .into_output();
    assert_eq!(output.roots.len(), 2);
    let mut roots = output.roots.iter();
    let vapor = roots.next().unwrap().l2.as_ref().unwrap();
    assert!(!vapor.native && !vapor.features.has_render_exprs());
    let vdom = roots.next().unwrap().l2.as_ref().unwrap();
    assert!(vdom.native && vdom.features.has_render_exprs());
}

#[test]
fn typed_callback_remains_accepted_on_both_source_producers_as_explicit_legacy_debt() {
    let source = "const App = () => <ul>{rows.map(function(value: Item) { return <i data-index={arguments[1]}>{value}</i>; })}</ul>;";
    let arena = Allocator::default();
    let plain = crate::lower_source_with_options(
        &arena,
        arena.as_oxc(),
        source,
        JsxLang::Tsx,
        options(
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
            true,
            VaporClientTarget::Disabled,
        ),
    )
    .0;
    let observed = lower_with_options(
        &arena,
        arena.as_oxc(),
        source,
        JsxLang::Tsx,
        options(
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
            true,
            VaporClientTarget::Disabled,
        ),
    );
    assert_eq!(complete(&plain), complete(&observed.into_output()));
    assert!(plain.diagnostics.is_empty());
    let root = plain.roots.first().unwrap().l2.as_ref().unwrap();
    assert!(root.native && root.features.has_for_ops() && !root.features.has_render_exprs());
}
