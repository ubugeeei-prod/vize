//! Props passed from a child component to its own `<slot>` outlets.
//!
//! `<slot>` is a Vue built-in rather than a normal component usage, but
//! `defineSlots` still provides a contextual prop type for outlet bindings.
//! Emitting those bindings as bare template expressions loses callback
//! parameter types and creates Vize-only `TS7006`.

mod collect;
mod condition_reads;
mod emit;
mod inference;
mod literal;
#[cfg(test)]
mod name_diagnostic_tests;
pub(crate) use inference::has_inferred_slots;

use vize_ast::RootNode;
use vize_carton::{CompactString, FxHashMap, FxHashSet, String, cstr};
use vize_semantic::{
    Croquis,
    croquis::{PassedProp, SpreadProp},
};

use crate::virtual_ts::generator::generics::references_any_identifier;
use crate::virtual_ts::generator::setup_scope::define_slots_type_requires_setup_scope;
use crate::virtual_ts::generic_parameters::GenericParameters;
use std::ops::Range;

pub(super) use emit::generate_scope_slot_outlet_checks;

pub(super) struct SlotOutlet {
    scope_id: u32,
    name: CompactString,
    name_is_dynamic: bool,
    name_source_range: Option<std::ops::Range<u32>>,
    start: u32,
    vif_guard: Option<CompactString>,
    props: Vec<PassedProp>,
    computed_values: FxHashMap<u32, ComputedSlotValue>,
    spread_props: Vec<SpreadProp>,
    event_handler_ranges: Vec<Range<u32>>,
}

struct ComputedSlotValue {
    /// Actual value bytes supplied by the parser, not a whole-attribute search.
    source: Option<Range<u32>>,
}

impl ComputedSlotValue {
    fn mapped_range(&self, offset: u32) -> Option<Range<usize>> {
        self.source
            .as_ref()
            .map(|range| (offset + range.start) as usize..(offset + range.end) as usize)
    }
}

/// The `<slot>` outlets of one component, grouped by the scope that generates
/// them, together with the single slots type reference every outlet payload is
/// resolved through. Both are derived once per component so the AST walk and
/// the type-reference decision are not repeated per scope.
#[derive(Default)]
pub(super) struct SlotOutletChecks {
    by_scope: FxHashMap<u32, Vec<SlotOutlet>>,
    slots_type: String,
    name_type: Option<String>,
    name_helper: String,
    name_bounds: Vec<(String, String)>,
    infer: bool,
    merge_payloads: bool,
    condition_reads: crate::virtual_ts::expressions::SlotConditionReads,
}

impl SlotOutletChecks {
    pub(super) fn collect(
        summary: &Croquis,
        root: Option<&RootNode<'_>>,
        generic_parameters: Option<&GenericParameters>,
    ) -> Self {
        let by_scope = collect::collect_slot_outlets_by_scope(summary, root);
        let infer = summary.macros.define_slots().is_none();
        let mut static_name_counts = FxHashMap::default();
        let mut dynamic_names = false;
        let mut outlet_count = 0;
        if infer {
            for outlet in by_scope.values().flatten() {
                outlet_count += 1;
                if outlet.name_is_dynamic {
                    dynamic_names = true;
                } else {
                    *static_name_counts.entry(outlet.name.clone()).or_insert(0) += 1;
                }
            }
        }
        let merge_payloads = static_name_counts.values().any(|count| *count > 1)
            || (dynamic_names && outlet_count > 1);
        // Only declared slots are non-optional functions a condition can test
        // as always defined; outlets read them through `slots`.
        let condition_reads = match root {
            Some(root)
                if !infer
                    && !by_scope.is_empty()
                    && super::super::script_facts::contains_binding(summary, "slots") =>
            {
                condition_reads::collect_slot_condition_reads(root)
            }
            _ => Default::default(),
        };
        let name_helper = slot_name_type_alias(summary, "$SlotNameConstraint");
        let (slots_type, name_type, name_bounds) = slots_type_refs(summary, generic_parameters);
        Self {
            by_scope,
            slots_type,
            name_type,
            name_helper,
            name_bounds,
            infer,
            merge_payloads,
            condition_reads,
        }
    }

    pub(super) fn condition_reads(&self) -> &crate::virtual_ts::expressions::SlotConditionReads {
        &self.condition_reads
    }

    pub(super) fn emit_helpers(&self, ts: &mut crate::virtual_ts::TextBuf) {
        emit::emit_slot_outlet_helpers(
            ts,
            &self.by_scope,
            self.name_type.is_some(),
            &self.name_helper,
            &self.name_bounds,
        );
        if self.infers_slots() && self.merge_payloads {
            inference::emit_inferred_slot_helpers(ts);
        }
        if self.infer
            && self
                .by_scope
                .values()
                .flatten()
                .any(|outlet| outlet.name_is_dynamic)
        {
            crate::virtual_ts::generated_names::push_lib_text(
                ts,
                "  function __vizeSlotName<const N extends PropertyKey>(name: N): N { return name; }\n",
            );
        }
    }

    /// Authored ranges of the outlet bindings, which the generated outlet
    /// literals already type; emitting them again as bare statements would
    /// drop that contextual type.
    pub(super) fn expression_ranges(
        &self,
        summary: &Croquis,
        source: crate::virtual_ts::expressions::ComponentPropSource<'_>,
        check_slot_outlet_props: bool,
        bindings: &crate::virtual_ts::template_binding_access::TemplateBindingAccess,
    ) -> FxHashSet<(u32, u32)> {
        collect::slot_outlet_expression_ranges(
            summary,
            &self.by_scope,
            source,
            check_slot_outlet_props || self.infer,
            bindings,
        )
    }

    pub(super) fn covers_event_handler_scope(&self, start: u32, end: u32) -> bool {
        self.by_scope.values().flatten().any(|outlet| {
            outlet
                .event_handler_ranges
                .iter()
                .any(|range| range.start == start && range.end == end)
        })
    }
}

/// The type `<slot>` outlet payloads are resolved through. A generic SFC whose
/// `defineSlots` type references its type parameters, or setup bindings that
/// may depend on them, exports `Slots` with those parameters re-declared, so
/// the bare alias would collapse to their defaults (#3065, #10221). The
/// payload keeps the invocation's parameters; name admission instead uses
/// their constraints, allowing deferred mapped keys without erasing payloads.
fn slots_type_refs(
    summary: &Croquis,
    generic_parameters: Option<&GenericParameters>,
) -> (String, Option<String>, Vec<(String, String)>) {
    let slots = crate::virtual_ts::generated_names::declared("$Slots");
    let Some(define_slots) = summary.macros.define_slots() else {
        return (slots, None, Vec::new());
    };
    let mut payload = slots.clone();
    // A bare macro carries no closed contract; only authored type arguments
    // define the name surface that an outlet can be checked against.
    let mut names = define_slots.type_args.as_ref().map(|_| slots);
    let mut bounds = Vec::new();
    if let Some(generic) = generic_parameters
        && names.is_some()
    {
        let parameters: Vec<String> = generic.parameter_names().map(String::from).collect();
        let slots_type = define_slots.type_args.as_deref().unwrap_or_default();
        if define_slots_type_requires_setup_scope(summary)
            || references_any_identifier(slots_type, &parameters)
        {
            let aliases: Vec<String> = parameters
                .iter()
                .enumerate()
                .map(|(index, _)| slot_name_type_alias(summary, &cstr!("$SlotNameBound{index}")))
                .collect();
            bounds = aliases
                .iter()
                .cloned()
                .zip(generic.constraint_types("any", &aliases))
                .collect();
            names = Some(cstr!("{payload}<{}>", aliases.join(", ")));
            payload = cstr!("{payload}<{}>", generic.names);
        }
    }
    if super::super::script_facts::contains_binding(summary, "slots") {
        payload = String::from("typeof slots");
    }
    (payload, names, bounds)
}

fn slot_name_type_alias(summary: &Croquis, base: &str) -> String {
    let mut name = crate::virtual_ts::generated_names::declared_dynamic(base);
    let mut suffix = 0;
    while crate::virtual_ts::helpers::hygiene::authored_binding(summary, &name) {
        suffix += 1;
        name = crate::virtual_ts::generated_names::declared_dynamic(&cstr!("{base}_{suffix}"));
    }
    name
}
