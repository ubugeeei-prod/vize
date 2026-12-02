//! Runtime props metadata; copied default expressions retain original ranges.
use super::super::props::{Options, Props};
use super::buffer::{Code, ModuleLinks};

/// `, { inheritAttrs: false, props: … }`: a list of keys, or an object when a
/// prop has runtime options.
pub(super) fn options<'a, L: ModuleLinks>(
    out: &mut Code<L>,
    props: &Props<'_>,
    origin: L::Origin<'a>,
) {
    let declared = props.declared();
    let inherit = props.rest().is_none();
    if declared.is_empty() && inherit {
        return;
    }
    out.push_str(", { ");
    if !inherit {
        out.push_str("inheritAttrs: false");
        if !declared.is_empty() {
            out.push_str(", ");
        }
    }
    if !declared.is_empty() {
        let object = declared.iter().any(|(_, options)| options.is_some());
        out.push_str(if object { "props: { " } else { "props: [" });
        for (index, (key, options)) in declared.iter().enumerate() {
            if index > 0 {
                out.push_str(", ");
            }
            vize_l0::js_string::push_js_string_literal(out, key);
            if object {
                out.push_str(": ");
                match options {
                    Some(options) => prop_options(out, options, origin),
                    None => out.push_str("null"),
                }
            }
        }
        out.push_str(if object { " }" } else { "]" });
    }
    out.push_str(" }");
}

fn prop_options<'a, L: ModuleLinks>(
    out: &mut Code<L>,
    options: &Options<'_>,
    origin: L::Origin<'a>,
) {
    out.push_str("{ ");
    if options.required {
        out.push_str("required: true, ");
    }
    if let Some(type_) = options.type_ {
        out.push_str("type: ");
        out.push_str(type_);
        out.push_str(", ");
    }
    out.push_str("default: ");
    if options.factory {
        out.push_str("() => (");
        out.original(options.default, origin);
        out.push(')');
    } else {
        out.original(options.default, origin);
    }
    if options.skip_factory {
        out.push_str(", skipFactory: true");
    }
    out.push_str(" }");
}
