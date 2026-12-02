//! Optional VNode props and their two TypeScript diagnostic anchors.

use crate::virtual_ts::{TextBuf, VizeSubSpan};
use std::ops::Range;
use vize_carton::append;

pub(super) struct KeyAnchors {
    argument: Range<usize>,
    name: Range<usize>,
}

pub(super) fn open(ts: &mut TextBuf, dynamic_target: Option<&str>) -> KeyAnchors {
    // A property lookup would admit undefined even when the optional property
    // rejects it under exactOptionalPropertyTypes (#14226).
    ts.push_str(" = (undefined as unknown as (props: ");
    if let Some(target) = dynamic_target {
        // Vue's VNode marker distinguishes an already constructed render node
        // from a component constructor. vue-tsc also leaves a union containing
        // a VNode unchecked, including nullable and constructor/VNode targets.
        // The retained component usage supplies the target's actual scope alias.
        append!(
            *ts,
            "[{}<typeof {target}, {{ readonly __v_isVNode: true }}>] extends [never] ? ",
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
    let name = ts.len()..ts.len() + 3;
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
