//! Optional VNode props and their two TypeScript diagnostic anchors.

use crate::virtual_ts::{TextBuf, VizeSubSpan};
use std::ops::Range;
use vize_carton::{String, append, cstr};
use vize_croquis::Croquis;

pub(super) fn vnode_type_name(summary: &Croquis) -> String {
    let mut name = String::const_new("__vize$KeyVNode");
    let mut suffix = 0;
    while crate::virtual_ts::helpers::hygiene::authored_binding(summary, &name) {
        suffix += 1;
        name = cstr!("__vize$KeyVNode_{suffix}");
    }
    crate::virtual_ts::generated_names::declared_dynamic(&name)
}

pub(crate) fn emit_vnode_import(ts: &mut TextBuf, summary: &Croquis) {
    let name = vnode_type_name(summary);
    // Resolve an unavailable type before contextual checking. An ignored
    // inline import type poisons the checked call even behind a guard.
    append!(
        *ts,
        "// @ts-ignore TS2305/TS2307: optional VNode discrimination.\nimport type {{ VNode as {name} }} from 'vue';\n"
    );
}

pub(crate) type DynamicKeyTarget<'a> = (&'a str, &'a str);

pub(super) struct KeyAnchors {
    argument: Range<usize>,
    name: Range<usize>,
}

pub(super) fn open(ts: &mut TextBuf, dynamic_target: Option<DynamicKeyTarget<'_>>) -> KeyAnchors {
    // A property lookup would admit undefined even when the optional property
    // rejects it under exactOptionalPropertyTypes (#14226).
    ts.push_str(" = (undefined as unknown as (props: ");
    if let Some((target, vnode)) = dynamic_target {
        // Published Vue types omit the internal VNode marker. Preserve the
        // old component check for definite call/construct signatures and when
        // the optional public import is unavailable.
        append!(
            *ts,
            "[typeof {target} extends ((...args: any[]) => any) | (abstract new (...args: any[]) => any) ? never : {}<typeof {target}, unknown extends {vnode} ? never : {vnode}>] extends [never] ? ",
            crate::virtual_ts::generated_names::lib("Extract")
        );
    }
    ts.push_str(crate::virtual_ts::generated_names::lib("Pick").as_str());
    ts.push_str("<$PublicComponentInputProps, \"key\">");
    if dynamic_target.is_some() {
        ts.push_str(" : unknown");
    }
    ts.push_str(") => void)(");
    let argument = ts.len()..ts.len() + 1;
    ts.push_str("{ ");
    // Include synthetic punctuation: this is a diagnostic anchor, never a
    // byte-for-byte authored property copy authorizing an editor operation.
    let name = ts.len()..ts.len() + 4;
    ts.push_str("key: ");
    KeyAnchors { argument, name }
}

impl KeyAnchors {
    pub(super) fn map(self, spans: &mut Vec<VizeSubSpan>, source: Range<usize>) {
        for generated in [self.argument, self.name] {
            spans.push(VizeSubSpan {
                gen_range: generated,
                src_range: source.clone(),
            });
        }
    }
}
