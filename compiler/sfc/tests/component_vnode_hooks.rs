//! `@vue:` listeners on a component are its `onVnode*` hooks: Vue's
//! `transformOn` rewrites `vue:before-unmount` to `vnode-before-unmount`
//! before it names the prop. The server render of a component with such
//! listeners is pinned as a compiler differential input.

use vize_compiler_sfc::{
    SfcCompileOptions, SfcParseOptions, TemplateCompileOptions, compile_sfc, parse_sfc,
};

const SOURCE: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/component-vnode-hooks/Layout.vue.txt"
);

const EXPECTED: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/component-vnode-hooks/module.expected.txt"
);

fn compile_ssr(source: &str) -> std::string::String {
    let parse = SfcParseOptions {
        filename: "Layout.vue".into(),
        ..Default::default()
    };
    let descriptor = parse_sfc(source, parse.clone()).expect("SFC");
    let result = compile_sfc(
        &descriptor,
        SfcCompileOptions {
            parse,
            template: TemplateCompileOptions {
                ssr: true,
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .expect("compile SFC");
    assert!(result.errors.is_empty(), "{:?}", result.errors);
    assert!(result.warnings.is_empty(), "{:?}", result.warnings);
    result.code.as_str().to_owned()
}

#[test]
fn ssr_module_matches_the_pinned_differential_reference() {
    assert_eq!(compile_ssr(SOURCE), EXPECTED);
}
