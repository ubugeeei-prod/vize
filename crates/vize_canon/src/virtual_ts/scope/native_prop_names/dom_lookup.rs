//! One structural DOM-name lookup per template, rather than per attribute.
use crate::virtual_ts::{TextBuf, generated_names, helpers::push_ts_string_literal};
use vize_carton::append;
use vize_relief::Namespace;

const NAME: &str = "__vize_dom_name";
const DECLARATION: &str = include_str!("dom-name-lookup.d.ts.txt");

#[derive(Default)]
pub(super) struct DomNameLookup {
    eligible: Option<bool>,
    emitted: bool,
}

impl DomNameLookup {
    pub(super) fn prepare(
        &mut self,
        ts: &mut TextBuf,
        (root, summary, script, _): super::IsolationOwner<'_, '_, '_>,
    ) -> bool {
        if !*self.eligible.get_or_insert_with(|| {
            // An authored reference (including escaped template text) keeps
            // its original lexical environment. Generic parameters and
            // script bindings must never capture the generated alias.
            !root.source.contains(NAME)
                && !root.source.contains('\\')
                && !root.source.contains('&')
                && !script.is_some_and(|text| text.contains(NAME) || text.contains('\\'))
                && !crate::virtual_ts::helpers::hygiene::authored_binding(summary, NAME)
                && generated_names::declared(NAME) == NAME
        }) {
            return false;
        }
        if !self.emitted {
            ts.push_str(DECLARATION);
            self.emitted = true;
        }
        true
    }
}

pub(super) fn push_reference(ts: &mut TextBuf, tag: &str, namespace: Namespace) {
    let map = generated_names::lib(match namespace {
        Namespace::Svg => "SVGElementTagNameMap",
        Namespace::MathMl => "MathMLElementTagNameMap",
        _ => "HTMLElementTagNameMap",
    });
    append!(*ts, "{NAME}<{map}, ");
    push_ts_string_literal(ts, tag);
    ts.push_str(">");
}
