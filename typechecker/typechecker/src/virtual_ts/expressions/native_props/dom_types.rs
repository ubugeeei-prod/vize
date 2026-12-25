//! Share DOM type instantiations without changing authored lookup semantics.
use super::{push_dom_element_lookup, push_ts_string_literal};
use crate::virtual_ts::{TextBuf, generated_names};
use vize_carton::append;
use vize_relief::Namespace;

pub(super) fn generate(
    ts: &mut TextBuf,
    tag: &str,
    namespace: Namespace,
    name: &str,
    shared: bool,
) {
    if shared {
        // Inline `infer` rescans a giant enclosing function for every use and
        // creates a fresh type parameter. The shared alias reuses the same
        // (namespace, tag, property) instantiation across files and scopes.
        let map = generated_names::lib(match namespace {
            Namespace::Svg => "SVGElementTagNameMap",
            Namespace::MathMl => "MathMLElementTagNameMap",
            _ => "HTMLElementTagNameMap",
        });
        let helper = generated_names::helper(
            "$DomElementProp",
            &["", "string | number | symbol", "string | number | symbol"],
        );
        append!(*ts, ": {helper}<{map}, ");
        push_ts_string_literal(ts, tag);
        ts.push_str(", ");
        push_ts_string_literal(ts, name);
        ts.push_str("> = ");
    } else {
        // An authored type keeps the original inline lookup instead of
        // capturing that lexical binding through the helper reference.
        ts.push_str(": ");
        push_dom_element_lookup(ts, tag, namespace);
        push_ts_string_literal(ts, name);
        ts.push_str(" extends keyof __E ? __E[");
        push_ts_string_literal(ts, name);
        ts.push_str("] : unknown : unknown) = ");
    }
}
