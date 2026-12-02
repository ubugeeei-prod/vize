use super::l2::L2ElementOp;
use vize_atelier_jsx::{JsxLang, lower_source_with_lint_syntax_for_vdom};
use vize_l0::Allocator;
use vize_l2::op::{ComponentCallee, Op};

#[test]
fn no_surface_rule_tags_keep_the_historical_component_family() {
    for source in [
        "const Bound = () => null; const A = <Bound is={read()} />;",
        "const Bound = 'Widget'; const A = <Bound id={next()} />;",
        "const A = <types.Current is={read()} />;",
        "const A = <Lib.Module.Current title='x' />;",
        "function render() { return <this.Current {...props} />; }",
    ] {
        let allocator = Allocator::default();
        let output = lower_source_with_lint_syntax_for_vdom(
            &allocator,
            allocator.as_oxc(),
            source,
            JsxLang::Jsx,
        );
        assert_eq!(output.roots().len(), 1, "{source}");
        let root = output.roots().next().unwrap();
        let page = root.lowered().l2.as_ref().unwrap();
        assert!(page.native);
        let [op @ Op::Component(component)] = page.root.ops.as_slice() else {
            panic!("component: {source}");
        };
        assert!(matches!(
            component.callee,
            ComponentCallee::DirectValue(_, _)
        ));
        assert_eq!(
            L2ElementOp::from_op(op).unwrap().tag(),
            "component",
            "old no-surface rule-facing tag: {source}"
        );
    }
}
