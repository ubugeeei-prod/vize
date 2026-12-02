//! Complete old packet projection controls over both real JSX producers.

use super::Walk;
use vize_atelier_jsx::{JsxLang, lower_source, lower_source_with_lint_syntax_for_vdom};
use vize_l0::Allocator;

#[test]
fn direct_value_roles_preserve_full_ordered_legacy_plugin_packets() {
    for source in [
        "const Bound = () => null; const App = () => <Bound is={read()} id={next()}>value</Bound>;",
        "const Bound = 'Widget'; const App = () => <Bound title='a&amp;b' is={read()} />;",
        "const Bound = null; const App = () => <Bound {...props} id={next()} />;",
        "const App = () => <types.Current is={read()} id={next()}>value</types.Current>;",
        "const App = () => <Lib.Module.Current title='x'><span /></Lib.Module.Current>;",
        "function render() { return <this.Current {...props} is={read()} />; }",
    ] {
        let legacy_arena = Allocator::default();
        let current_arena = Allocator::default();
        let legacy = lower_source(&legacy_arena, legacy_arena.as_oxc(), source, JsxLang::Jsx);
        let current = lower_source_with_lint_syntax_for_vdom(
            &current_arena,
            current_arena.as_oxc(),
            source,
            JsxLang::Jsx,
        );
        let mut before = Walk::default();
        let mut after = Walk::default();
        assert_eq!(legacy.roots.len(), 1, "{source}");
        assert_eq!(current.roots().len(), 1, "{source}");
        for root in &legacy.roots {
            let page = root.l2.as_ref().expect("old accepted projection");
            assert!(!page.native, "old transport producer");
            before.region(&page.root, None);
        }
        for root in current.roots() {
            let page = root
                .lowered()
                .l2
                .as_ref()
                .expect("canonical accepted projection");
            assert!(page.native, "actual current producer");
            after.region(&page.root, None);
        }
        assert_eq!(
            after.nodes, before.nodes,
            "complete fields/spans/order: {source}"
        );
        assert_eq!(
            serde_json::to_vec(&after.nodes).unwrap(),
            serde_json::to_vec(&before.nodes).unwrap(),
            "complete public bytes: {source}"
        );
    }
}
