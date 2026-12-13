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
    let extract = crate::virtual_ts::generated_names::lib("Extract");
    let record = crate::virtual_ts::generated_names::lib("Record");
    let typed = vize_carton::cstr!(
        "__DefineProps<__LooseRequired<_T>, {extract}<{boolean_keys}<_T>, keyof __LooseRequired<_T>>>"
    );
    let runtime = vize_carton::cstr!(
        "__RuntimePropShape<_T> & {{ readonly [K in keyof _T & ({keys})]: any }}"
    );
    if hoisted {
        append!(
            *ts,
            "  const defineProps = __vize_defineProps as {{\n    <_T = unknown>(): {typed};\n    <const _T extends readonly string[]>(_props: _T): {{ [K in _T[number]]?: any }};\n    <const _T extends {record}<string, any>>(_props: _T): {runtime};\n  }};\n"
        );
    } else {
        append!(
            *ts,
            "  function defineProps<_T = unknown>(): {typed};\n  function defineProps<const _T extends readonly string[]>(_props: _T): {{ [K in _T[number]]?: any }};\n  function defineProps<const _T extends {record}<string, any>>(_props: _T): {runtime};\n  function defineProps(_props?: any) {{ void _props; return undefined as any; }}\n"
        );
    }
}
