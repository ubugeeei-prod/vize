//! `@vue:` lifecycle listeners on components and dynamic components are the
//! `onVnode*` hook props, as `@vue/compiler-vapor` writes them (3.6.0-rc.9
//! through rc.17).

#![expect(
    clippy::disallowed_macros,
    clippy::disallowed_types,
    reason = "test fixtures build and compare std strings"
)]

use super::{VaporCompilerOptions, compile_vapor};
use vize_carton::Allocator;

fn compiled(source: &str, retained: bool) -> std::string::String {
    let allocator = Allocator::new();
    let result = compile_vapor(
        &allocator,
        source,
        VaporCompilerOptions {
            davinci_retained_lane: retained,
            ..Default::default()
        },
    );
    assert!(
        result.error_messages.is_empty(),
        "{:?}",
        result.error_messages
    );
    std::string::String::from(result.code.as_str())
}

const ASSET_IMPORTS: &str = "import { resolveComponent as _resolveComponent, createComponentWithFallback as _createComponentWithFallback } from 'vue';\n\nexport function render(_ctx) {\n  const _component_Comp = _resolveComponent(\"Comp\")\n";

#[test]
fn vue_lifecycle_listeners_are_vnode_hook_props() {
    let cases = [
        (
            r#"<Comp @vue:mounted="foo" />"#,
            std::format!(
                "{ASSET_IMPORTS}  const n0 = _createComponentWithFallback(_component_Comp, {{ onVnodeMounted: () => (_ctx.foo) }}, null, true)\n  return n0\n}}"
            ),
        ),
        (
            r#"<Comp @vue:before-update="foo" v-on:vue:unmounted="bar" />"#,
            std::format!(
                "{ASSET_IMPORTS}  const n0 = _createComponentWithFallback(_component_Comp, {{\n    onVnodeBeforeUpdate: () => (_ctx.foo),\n    onVnodeUnmounted: () => (_ctx.bar)\n  }}, null, true)\n  return n0\n}}"
            ),
        ),
        (
            r#"<component :is="view" @vue:mounted="foo" />"#,
            "import { createDynamicComponent as _createDynamicComponent } from 'vue';\n\nexport function render(_ctx) {\n  const n0 = _createDynamicComponent(() => (_ctx.view), { onVnodeMounted: () => (_ctx.foo) }, null, true)\n  return n0\n}".into(),
        ),
    ];
    for retained in [false, true] {
        for (source, expected) in &cases {
            assert_eq!(
                compiled(source, retained).trim_end(),
                expected,
                "{source} retained={retained}"
            );
        }
    }
}
