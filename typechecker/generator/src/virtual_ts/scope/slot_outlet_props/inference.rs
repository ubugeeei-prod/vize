//! Export slot payloads from the lexical scopes that infer their types.

use vize_ast::{RootNode, TemplateChildNode};
use vize_carton::{String, append, cstr};
use vize_semantic::{Croquis, ScopeId, ScopeKind};
use vize_shared_lib::ts;

use super::SlotOutletChecks;
use crate::virtual_ts::helpers::push_ts_string_literal;

/// Merge the directly generated slot maps before exporting them. Each slot
/// keeps one call signature, whose payload contains every contributing outlet.
/// Lexical child scopes return the same carrier, so no overload sampling or
/// arbitrary signature bound is needed at the parent component boundary.
const INFERRED_SLOT_HELPERS: &str = r#"  type $InferredSlotKeys<U> = U extends any ? keyof U : never;
  type $InferredSlotOptionalKeys<U> = U extends any ? { [K in keyof U]-?: {} extends Pick<U, K> ? K : never }[keyof U] : never;
  type $InferredSlotRequiredKeys<U> = Exclude<keyof U, $InferredSlotOptionalKeys<U>>;
  type $InferredSlotValue<U, K extends PropertyKey> = U extends any ? (K extends keyof U ? U[K] : never) : never;
  type $InferredSlotMerge<U> = { [K in $InferredSlotRequiredKeys<U>]: $InferredSlotValue<U, K> } & { [K in Exclude<$InferredSlotKeys<U>, $InferredSlotRequiredKeys<U>>]?: $InferredSlotValue<U, K> };
  type $InferredSlotIntersection<U> = (U extends any ? (member: U) => void : never) extends (member: infer I) => void ? I : never;
  type $InferredSlotUnify<P> = $IsAny<P> extends true ? P : [P] extends [$InferredSlotIntersection<P>] ? P : $InferredSlotMerge<P>;
  type $InferredSlotPayload<S, K extends PropertyKey> = S extends any ? K extends keyof S ? NonNullable<S[K]> extends (props: infer P, ...args: any[]) => any ? P : never : never : never;
  type $InferredSlotMap<S, K extends PropertyKey> = [K] extends [never] ? {} : $InferredSlotIntersection<{ [P in K]: { [N in P]?: (props: $InferredSlotUnify<$InferredSlotPayload<S, P>>) => any } }[K]>;
  // A nested scope may already combine explicit slots with a string index.
  type $NamedSlotOutlets<S> = S extends any ? { [K in keyof S as string extends K ? never : K]: S[K] } : never;
  type $InferredSlots<S, Named = $NamedSlotOutlets<S>> = $InferredSlotMap<Named, $InferredSlotKeys<Named>> & (string extends $InferredSlotKeys<S> ? $InferredSlotMap<S, string> : {});
"#;

pub(super) fn emit_inferred_slot_helpers(ts: &mut crate::virtual_ts::TextBuf) {
    crate::virtual_ts::generated_names::push_lib_text(ts, INFERRED_SLOT_HELPERS);
}

pub(crate) fn has_inferred_slots(summary: &Croquis, root: Option<&RootNode<'_>>) -> bool {
    summary.macros.define_slots().is_none()
        && root.is_some_and(|root| has_outlet(root.children.as_slice()))
}

fn has_outlet(children: &[TemplateChildNode<'_>]) -> bool {
    children.iter().any(|child| match child {
        TemplateChildNode::Element(element) => {
            element.tag == "slot" || has_outlet(element.children.as_slice())
        }
        TemplateChildNode::If(node) => node
            .branches
            .iter()
            .any(|branch| has_outlet(branch.children.as_slice())),
        TemplateChildNode::For(node) => has_outlet(node.children.as_slice()),
        _ => false,
    })
}

fn boundary(summary: &Croquis, mut id: ScopeId) -> Option<ScopeId> {
    loop {
        let scope = summary.scopes.get_scope(id)?;
        if matches!(scope.kind, ScopeKind::VFor | ScopeKind::VSlot) {
            return Some(id);
        }
        id = scope.parent()?;
    }
}

impl SlotOutletChecks {
    pub(super) fn infers_slots(&self) -> bool {
        self.infer && !self.by_scope.is_empty()
    }

    pub(in crate::virtual_ts::scope) fn captures_scope(
        &self,
        summary: &Croquis,
        id: ScopeId,
    ) -> bool {
        self.infers_slots()
            && self.by_scope.keys().any(|outlet_scope| {
                let mut cursor = Some(ScopeId::new(*outlet_scope));
                while let Some(current) = cursor {
                    if current == id {
                        return true;
                    }
                    cursor = summary
                        .scopes
                        .get_scope(current)
                        .and_then(|scope| scope.parent());
                }
                false
            })
    }

    pub(in crate::virtual_ts::scope) fn emit_result(
        &self,
        ts: &mut crate::virtual_ts::TextBuf,
        summary: &Croquis,
        scope_id: Option<ScopeId>,
        indent: &str,
    ) {
        if !self.infers_slots() {
            return;
        }
        let ty = self.result_type(summary, scope_id);
        if scope_id.is_some_and(|id| {
            summary
                .scopes
                .get_scope(id)
                .is_some_and(|scope| scope.kind == ScopeKind::VFor)
        }) {
            append!(*ts, "{indent}return [{{}} as {ty}];\n");
        } else {
            append!(*ts, "{indent}return {{}} as {ty};\n");
        }
    }

    /// The template scope returns the values of `record` (what a generic
    /// component forwards to its root, the ref instances it instantiates) next
    /// to the slots it infers, each under its own key.
    pub(in crate::virtual_ts::scope) fn emit_root_result(
        &self,
        ts: &mut crate::virtual_ts::TextBuf,
        summary: &Croquis,
        record: &[(&str, String)],
    ) {
        if record.is_empty() {
            return self.emit_result(ts, summary, None, "  ");
        }
        ts! { &mut *ts =>
            #("  return ")
            {
                #(" ")
                #{
                    if self.infers_slots() {
                        let ty = self.result_type(summary, None);
                        append!(
                            *__ts,
                            "{}: {{}} as {}, ",
                            crate::virtual_ts::scope::SLOTS_RETURN_KEY,
                            ty
                        );
                    }
                    for (key, value) in record {
                        append!(*__ts, "{key}: {value}, ");
                    }
                }
            }
            #(";\n")
        }
    }

    fn result_type(&self, summary: &Croquis, scope_id: Option<ScopeId>) -> String {
        let mut types = Vec::new();
        let mut outlets: Vec<_> = self.by_scope.values().flatten().collect();
        outlets.sort_by_key(|outlet| outlet.start);
        for outlet in outlets {
            if boundary(summary, ScopeId::new(outlet.scope_id)) != scope_id {
                continue;
            }
            let mut slot = String::default();
            if outlet.name_is_dynamic {
                append!(
                    slot,
                    "{{ [K in {}<typeof __vize_slot_name_{}>]?: (props: typeof __vize_slot_payload_{}) => any }}",
                    crate::virtual_ts::generated_names::lib("NonNullable"),
                    outlet.start,
                    outlet.start
                );
            } else {
                ts! { &mut slot =>
                    {
                        #(" ")
                        #{
                            push_ts_string_literal(__ts, outlet.name.as_str());
                            append!(
                                *__ts,
                                "?: (props: typeof __vize_slot_payload_{}) => any",
                                outlet.start
                            );
                        }
                    }
                }
            }
            types.push(slot);
        }
        for scope in summary.scopes.iter() {
            if !matches!(scope.kind, ScopeKind::VFor | ScopeKind::VSlot)
                || !self.captures_scope(summary, scope.id)
                || scope.parent().and_then(|parent| boundary(summary, parent)) != scope_id
            {
                continue;
            }
            let id = scope.id.as_u32();
            types.push(if matches!(scope.kind, ScopeKind::VFor) {
                cstr!(
                    "{}<typeof __vize_slot_scope_{id}[number]>",
                    crate::virtual_ts::generated_names::lib("NonNullable")
                )
            } else {
                cstr!(
                    "{}<typeof __vize_slot_scope_{id}>",
                    crate::virtual_ts::generated_names::lib("ReturnType")
                )
            });
        }
        if types.is_empty() {
            String::from("{}")
        } else if self.merge_payloads {
            cstr!("$InferredSlots<{}>", types.join(" | "))
        } else {
            types.join(" & ").into()
        }
    }
}
