//! One structural DOM-name lookup per template, rather than per attribute.
use crate::virtual_ts::{TextBuf, generated_names, helpers::push_ts_string_literal};
use vize_carton::{FxHashMap, String, append};
use vize_relief::Namespace;

const NAME: &str = "__vize_dom_name";
const DECLARATION: &str = include_str!("dom-name-lookup.d.ts.txt");
const REUSE_MIN_BYTES: usize = 64 * 1024;

#[derive(Clone, Copy)]
pub(super) enum NameTarget {
    Inline,
    Shared,
    Declare,
    Reuse(u32),
}

#[derive(Default)]
pub(super) struct DomNameLookup {
    eligible: Option<bool>,
    emitted: bool,
    reuse_eligible: Option<bool>,
    targets: FxHashMap<(String, u8), u32>,
}

impl DomNameLookup {
    pub(super) fn prepare(
        &mut self,
        ts: &mut TextBuf,
        (root, summary, script, parses): super::IsolationOwner<'_, '_, '_>,
        (tag, namespace, id): (&str, Namespace, u32),
    ) -> NameTarget {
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
            return NameTarget::Inline;
        }
        if !self.emitted {
            ts.push_str(DECLARATION);
            self.emitted = true;
        }
        if !*self.reuse_eligible.get_or_insert_with(|| {
            root.source.len() >= REUSE_MIN_BYTES
                && super::isolation::may_isolate(root, summary, script, parses)
        }) {
            return NameTarget::Shared;
        }
        // Every write has the same explicit Partial<Element> target. These
        // generated checks read no authored value, and admission excludes
        // authored references to their private bindings. Read the variable
        // once at its declaration, so later writes need no flow-type reads.
        let namespace_key = match namespace {
            Namespace::Svg => 1,
            Namespace::MathMl => 2,
            _ => 0,
        };
        let key = (String::from(tag), namespace_key);
        if let Some(previous_id) = self.targets.get(&key) {
            return NameTarget::Reuse(*previous_id);
        }
        self.targets.insert(key, id);
        NameTarget::Declare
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
