//! Keep proven literal-null prop types on the setup macro's actual result.
//! The shared helper ABI and all other runtime constructor paths stay intact.
use vize_carton::{CompactString, append};
use vize_croquis::Croquis;

pub(super) fn keys(summary: &Croquis) -> Option<CompactString> {
    let call = summary.macros.define_props()?;
    if call.type_args.is_some() || !call.runtime_args.as_deref()?.contains("null") {
        return None;
    }
    let mut keys = CompactString::default();
    for prop in summary.macros.props() {
        if prop.prop_type.as_deref() != Some("any") {
            continue;
        }
        let key = serde_json::to_string(prop.name.as_str()).ok()?;
        if !keys.is_empty() {
            keys.push_str(" | ");
        }
        keys.push_str(&key);
    }
    (!keys.is_empty()).then_some(keys)
}

pub(super) fn emit(ts: &mut crate::virtual_ts::TextBuf, keys: &str, hoisted: bool, generic: bool) {
    let boolean_keys = if generic {
        "$DefinePropsBooleanKeys"
    } else {
        "$BooleanKey"
    };
    let typed = vize_carton::cstr!(
        "__DefineProps<__LooseRequired<_T>, Extract<{boolean_keys}<_T>, keyof __LooseRequired<_T>>>"
    );
    let runtime = vize_carton::cstr!(
        "__RuntimePropShape<_T> & {{ readonly [K in keyof _T & ({keys})]: any }}"
    );
    let mut declaration = CompactString::default();
    if hoisted {
        append!(
            declaration,
            "  const defineProps = __vize_defineProps as {{\n    <_T = unknown>(): {typed};\n    <const _T extends readonly string[]>(_props: _T): {{ [K in _T[number]]?: any }};\n    <const _T extends Record<string, any>>(_props: _T): {runtime};\n  }};\n"
        );
    } else {
        append!(
            declaration,
            "  function defineProps<_T = unknown>(): {typed};\n  function defineProps<const _T extends readonly string[]>(_props: _T): {{ [K in _T[number]]?: any }};\n  function defineProps<const _T extends Record<string, any>>(_props: _T): {runtime};\n  function defineProps(_props?: any) {{ void _props; return undefined as any; }}\n"
        );
    }
    crate::virtual_ts::generated_names::push_lib_text(ts, &declaration);
}

#[cfg(test)]
mod tests {
    use crate::batch::generate_vue_content_mapper_transform;
    use std::path::Path;

    #[test]
    fn literal_null_macro_results_receive_any_without_widening_other_constructors() {
        for (option, expected) in [
            ("null", true),
            ("{ type: null, required: true }", true),
            ("{ type: null, required: false }", true),
            ("{ type: Number }", false),
            ("{ type: undefined }", false),
            ("{ type: [String, null] }", false),
            (
                "{ type: null as unknown as import('vue').PropType<number> }",
                false,
            ),
            ("{ type: null, type: String }", false),
            ("{ type: null, ...options }", false),
        ] {
            let source = format!(
                "<script setup lang='ts'>const props = defineProps({{ target: {option} }}); function use(el: HTMLElement) {{ return el.id; }} use(props.target);</script><template><div /></template>"
            );
            let result = generate_vue_content_mapper_transform(
                Path::new("/tmp/runtime-null-14812/App.vue"),
                &source,
            )
            .unwrap();
            let runtime_results: Vec<_> = result
                .text
                .lines()
                .filter_map(|line| {
                    line.trim().strip_prefix(
                        "function defineProps<const _T extends Record<string, any>>(_props: _T): ",
                    )
                })
                .collect();
            let expected_result = if expected {
                "__RuntimePropShape<_T> & { readonly [K in keyof _T & (\"target\")]: any };"
            } else {
                "__RuntimePropShape<_T>;"
            };
            assert_eq!(runtime_results, [expected_result], "{option}");
        }
    }
}
