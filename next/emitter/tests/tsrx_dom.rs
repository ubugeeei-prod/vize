//! TSRX modules on the DOM target (#6858). Each module under
//! `tests/_fixtures/tsrx/mount/` has its committed DOM output (TypeScript: host code is kept) beside it; the
//! mounted-parity test (`tests/tooling/tsrx-mount.test.ts`) runs exactly those
//! bytes against the pinned reference. `VIZE_TSRX_DOM_WRITE=1` rewrites them.
#[cfg(test)]
mod cases {
    use std::path::Path;
    use vize_compiler_emitter::lang::tsrx::{CompileOptions, Target, compile};
    use vize_compiler_emitter::targets::dom::artifact::{
        DomEmitOptions, emit_dom_source_with_options,
    };
    use vize_ir_l1_to_l2::LegacyCaps;
    use vize_shared_lib::Allocator;

    const MODULES: [&str; 19] = [
        "and",
        "attributes",
        "branches",
        "counter",
        "default",
        "directive",
        "dynamic",
        "empty",
        "empty-consumers",
        "empty-fragments",
        "loops",
        "map",
        "nested",
        "props",
        "returns",
        "shadow",
        "slots",
        "typed",
        "values",
    ];

    #[test]
    fn vue_dom_keeps_bare_attributes_equivalent_to_empty_strings() {
        let arena = Allocator::default();
        let emit = |source| {
            emit_dom_source_with_options(&arena, source, LegacyCaps::VUE3, &DomEmitOptions::DEFAULT)
                .unwrap()
                .code
        };
        assert_eq!(
            emit("<input required data-enabled />"),
            emit("<input required=\"\" data-enabled=\"\" />"),
        );
    }

    #[test]
    fn merged_tsrx_style_preserves_css_quotes_and_decodes_entities_once() {
        let source = r#"export function Probe({extra}: {extra: object}) @{
            <div style="--label: &quot;a\&quot;&#59;b&quot;; color: red&#59;background: blue; background-image: url('/icons/&amp;copy;.svg'); --note: /* don't; ( */ red; border-color: lime" style={extra} />
        }"#;
        let code = compile(
            source,
            &CompileOptions {
                filename: "probe.tsrx",
                target: Target::Dom,
                source_map: false,
                erase_types: false,
            },
        )
        .unwrap()
        .code;
        let static_style = code
            .lines()
            .find_map(|line| {
                line.trim()
                    .strip_prefix("style: _normalizeStyle([")?
                    .strip_suffix(", __props.extra])")
            })
            .expect("merged static and bound style");
        assert_eq!(
            static_style,
            concat!(
                r#"{"--label":"\"a\\\";b\"","color":"red","background":"blue","#,
                r#""background-image":"url('/icons/&copy;.svg')","#,
                r#""--note":"/* don't; ( */ red","border-color":"lime"}"#,
            )
        );
    }

    #[test]
    fn merged_tsrx_style_preserves_component_values_and_skips_leading_comments() {
        let source = r#"export function Probe({extra}: {extra: object}) @{
            <div style="/* first */ /* second */ color: r&#101;d; --brace: {a;[b;c]}; --bracket: [a;b]; background-image: URL( /icons/*/logo.svg); --hash: #url(foo(bar);baz); --at: @url(foo(bar);baz); --escaped: \75 rl(/icons/*/logo.svg); --note: fn(/* ) ' ; */ red); border-color: lime" style={extra} />
        }"#;
        let code = compile(
            source,
            &CompileOptions {
                filename: "probe.tsrx",
                target: Target::Dom,
                source_map: false,
                erase_types: false,
            },
        )
        .unwrap()
        .code;
        let static_style = code
            .lines()
            .find_map(|line| {
                line.trim()
                    .strip_prefix("style: _normalizeStyle([")?
                    .strip_suffix(", __props.extra])")
            })
            .expect("merged static and bound style");
        assert_eq!(
            static_style,
            concat!(
                r#"{"color":"red","--brace":"{a;[b;c]}","--bracket":"[a;b]","#,
                r#""background-image":"URL( /icons/*/logo.svg)","#,
                r##""--hash":"#url(foo(bar);baz)","--at":"@url(foo(bar);baz)","##,
                r#""--escaped":"\\75 rl(/icons/*/logo.svg)","#,
                r#""--note":"fn(/* ) ' ; */ red)","border-color":"lime"}"#,
            )
        );
    }

    #[test]
    fn mounted_parity_modules_emit_their_committed_dom_output() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/_fixtures/tsrx/mount");
        let write = std::env::var_os("VIZE_TSRX_DOM_WRITE").is_some();
        for module in MODULES {
            let source = std::fs::read_to_string(root.join([module, ".tsrx"].concat())).unwrap();
            let options = CompileOptions {
                filename: module,
                target: Target::Dom,
                source_map: false,
                erase_types: false,
            };
            let code = match compile(&source, &options) {
                Ok(compiled) => compiled.code,
                Err(failure) => panic!("{module}: {:?}", failure.diagnostics),
            };
            let committed = root.join([module, ".dom.ts"].concat());
            if write {
                std::fs::write(&committed, code.as_str()).unwrap();
            }
            assert_eq!(
                code.as_str(),
                std::fs::read_to_string(&committed).unwrap(),
                "{module}"
            );
        }
    }
}
