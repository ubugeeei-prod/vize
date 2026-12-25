use super::fixture::{children, lower};
use crate::{JsxCompatMode, JsxOutputMode};
use vize_ast::TemplateChildNode;
use vize_shared_lib::Allocator;

#[test]
fn helper_collision_in_a_default_cannot_fall_back_to_a_lossy_list() {
    let source = "const App = () => <ul>{rows.map(function callback(value = ((_openBlock) => _openBlock)(1)) { return <i>{callback.name}</i>; })}</ul>;";
    for retain in [false, true] {
        let arena = Allocator::default();
        let actual = lower(
            &arena,
            source,
            retain,
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
        );
        assert!(actual.diagnostics.iter().any(|d| d.is_error()));
        assert!(!matches!(children(&actual), [TemplateChildNode::For(_)]));
    }
}
