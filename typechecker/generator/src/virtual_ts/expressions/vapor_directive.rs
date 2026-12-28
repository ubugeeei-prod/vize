//! A custom directive in a Vapor component is a plain function:
//! `(node, value?: () => T, argument?, modifiers?) => void`. The template calls
//! it directly, so the value is checked through its getter and the argument
//! and modifiers as the positional parameters they are.

use std::ops::Range;

use super::directive_values::{DirectiveValueBinding, DirectiveValueProjection};
use crate::virtual_ts::helpers::push_ts_string_literal;
use crate::virtual_ts::types::VizeMapping;
use vize_carton::append;
use vize_shared_lib::ts;

pub(super) fn generate(
    ts: &mut crate::virtual_ts::TextBuf,
    mappings: &mut Vec<VizeMapping>,
    (name, projection, source): (&str, DirectiveValueProjection<'_>, Range<usize>),
    binding: &DirectiveValueBinding,
    template_offset: u32,
    indent: &str,
) {
    let variable = binding.variable.as_str();
    if binding.in_setup {
        append!(
            *ts,
            "{indent}const {name} = __vizeVaporDirective({variable});\n"
        );
    } else {
        let registered = if binding.has_default_alias {
            "typeof __default__"
        } else {
            "unknown"
        };
        append!(
            *ts,
            "{indent}const {name} = __vizeVaporDirective(__vizeRegisteredDirective<{registered}, \"{variable}\">());\n",
        );
    }
    append!(*ts, "{indent}{name}(null!, () => (");
    let value_start = ts.len();
    let mapped_len = (projection.mapped_start + projection.mapped_len).min(projection.text.len());
    ts.push_str(projection.text);
    mappings.push(projection.mapping(value_start..value_start + mapped_len, source));
    ts.push_str("), ");

    let mut push_mapped =
        |ts: &mut crate::virtual_ts::TextBuf, text: &str, source: Range<usize>| {
            let gen_start = ts.len();
            ts.push_str(text);
            mappings.push(VizeMapping {
                gen_range: gen_start..ts.len(),
                src_range: source,
                sub_spans: Vec::new(),
            });
        };
    let in_template = |(start, end): (u32, u32)| {
        (template_offset + start) as usize..(template_offset + end) as usize
    };

    match &binding.arg {
        Some((arg, range)) => {
            let mut literal = crate::virtual_ts::TextBuf::default();
            push_ts_string_literal(&mut literal, arg.as_str());
            push_mapped(ts, literal.as_str(), in_template(*range));
        }
        None => ts.push_str("undefined"),
    }
    ts.push_str(", ");
    if binding.modifiers.is_empty() {
        ts.push_str("undefined");
    } else {
        ts! { &mut *ts =>
            {
                #(" ")
                #{
                    for (modifier, range) in &binding.modifiers {
                        let mut key = crate::virtual_ts::TextBuf::default();
                        push_ts_string_literal(&mut key, modifier.as_str());
                        push_mapped(__ts, key.as_str(), in_template(*range));
                        __ts.push_str(": true, ");
                    }
                }
            }
        }
    }
    ts.push_str("); // CustomDirective\n");
}
