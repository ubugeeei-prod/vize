//! The `v-model` pass (P2-9 series 5): semantics pins.
//!
//! Exact-equality oracles over the pass's two products — the two legacy
//! validations with relief's exact wording, and the sparse fault table
//! that mirrors the legacy lane's removal of invalid models — plus the
//! scope-environment rules the port mirrors from the live transform
//! (`crates/vize_atelier_core/src/lane/element.rs` +
//! `crates/vize_atelier_core/src/lane/traverse.rs`). The TS-17 folio
//! snapshots live in `vmodel_pass_snapshot.rs`.

use crate::support;

use vize_l0::diag::{Severity, Stage};
use vize_l1_to_l2::exemptions;
use vize_l1_to_l2::pass::vmodel;
use vize_l2::analysis::model_facts::{ModelAnalysis, ModelFault};

use support::{assert_transformed_sound, with_transformed};

#[test]
fn a_model_on_a_v_for_alias_is_flagged_with_reliefs_wording() {
    let source = r#"<li v-for="item in xs"><input v-model="item"></li>"#;
    with_transformed(source, |lowered, _, facts, _| {
        assert_eq!(lowered.diagnostics.len(), 1);
        let diagnostic = &lowered.diagnostics[0];
        assert_eq!(diagnostic.severity(), Severity::Error);
        assert_eq!(diagnostic.exemption(), Some(&exemptions::V_MODEL));
        assert_eq!(diagnostic.stage, Stage::Semantic);
        assert_eq!(diagnostic.message.as_str(), vmodel::ON_SCOPE_MESSAGE);
        // The fault fact is the legacy removal's preserving twin: one
        // sparse entry, keyed by the model binding op's page-order id
        // (%0 ui.for, %1 li, %2 input, %3 the model binding).
        let entries = facts.facts().model_faults.sorted_entries();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].0.index(), 3);
        assert_eq!(
            entries[0].1,
            &ModelAnalysis {
                fault: ModelFault::OnScope,
            }
        );
    });
    assert_transformed_sound(source, "for-alias");
}

#[test]
fn the_key_and_index_aliases_are_scope_names_too() {
    let source = r#"<td v-for="(value, key, index) in obj"><input v-model="index"></td>"#;
    with_transformed(source, |lowered, _, _, _| {
        assert_eq!(lowered.diagnostics.len(), 1);
        assert_eq!(
            lowered.diagnostics[0].message.as_str(),
            vmodel::ON_SCOPE_MESSAGE
        );
    });
}

#[test]
fn a_model_on_a_slot_prop_is_flagged() {
    let source = r#"<Card v-slot="row"><input v-model="row"></Card>"#;
    with_transformed(source, |lowered, _, facts, _| {
        assert_eq!(lowered.diagnostics.len(), 1);
        assert_eq!(
            lowered.diagnostics[0].message.as_str(),
            vmodel::ON_SCOPE_MESSAGE
        );
        assert_eq!(facts.facts().model_faults.len(), 1);
    });
    assert_transformed_sound(source, "slot-prop");
}

#[test]
fn the_carriers_own_model_is_outside_its_slot_scope() {
    // The live lane processes an element's own props before entering its
    // v-slot scope (`traverse_node` order), so the carrier's own model
    // never sees its own slot prop.
    let source = r#"<Card v-slot="x" v-model="x">y</Card>"#;
    with_transformed(source, |lowered, _, facts, _| {
        assert_eq!(lowered.diagnostics, vec![]);
        assert!(facts.facts().model_faults.is_empty());
    });
}

#[test]
fn a_pattern_params_scope_declares_every_bound_name() {
    // Vue's `trackSlotScopes` registers each name the params pattern
    // binds: nested, default-valued, renamed and rest positions, on a
    // component's own `v-slot` and on a `<template #slot>` alike.
    for (name, source) in [
        (
            "object",
            r#"<Card v-slot="{ row }"><input v-model="row"></Card>"#,
        ),
        (
            "template",
            r#"<Card><template #default="{ row }"><input v-model="row"></template></Card>"#,
        ),
        (
            "nested",
            r#"<Card v-slot="{ a: { row } }"><input v-model="row"></Card>"#,
        ),
        (
            "default",
            r#"<Card v-slot="{ row = 1 }"><input v-model="row"></Card>"#,
        ),
        (
            "renamed",
            r#"<Card v-slot="{ item: row }"><input v-model="row"></Card>"#,
        ),
        (
            "rest",
            r#"<Card v-slot="{ a, ...row }"><input v-model="row"></Card>"#,
        ),
        (
            "array-rest",
            r#"<Card v-slot="[a, ...row]"><input v-model="row"></Card>"#,
        ),
        (
            "annotated",
            r#"<Card v-slot="{ row }: Props"><input v-model="row"></Card>"#,
        ),
        (
            "inner-loop",
            r#"<Card v-slot="{ row }"><p v-for="x in xs"><input v-model="row"></p></Card>"#,
        ),
    ] {
        with_transformed(source, |lowered, _, facts, _| {
            let messages = lowered
                .diagnostics
                .iter()
                .map(|diagnostic| diagnostic.message.as_str())
                .collect::<Vec<_>>();
            assert_eq!(messages, [vmodel::ON_SCOPE_MESSAGE], "{name}");
            let faults = facts
                .facts()
                .model_faults
                .sorted_entries()
                .into_iter()
                .map(|(_, fact)| fact.fault)
                .collect::<Vec<_>>();
            assert_eq!(faults, [ModelFault::OnScope], "{name}");
        });
        assert_transformed_sound(source, name);
    }
}

#[test]
fn a_pattern_scope_leaves_other_reads_valid() {
    // A property key, a default value's read, a member of a bound name
    // and an unparsable pattern declare nothing the model writes.
    for source in [
        r#"<Card v-slot="{ item: row }"><input v-model="item"></Card>"#,
        r#"<Card v-slot="{ row = draft }"><input v-model="draft"></Card>"#,
        r#"<Card v-slot="{ row }"><input v-model="row.value"></Card>"#,
        r#"<Card v-slot="{ rows }"><input v-model="row"></Card>"#,
        r#"<Card v-slot="{ row"><input v-model="row"></Card>"#,
    ] {
        with_transformed(source, |lowered, _, facts, _| {
            assert_eq!(lowered.diagnostics, vec![], "{source}");
            assert!(facts.facts().model_faults.is_empty(), "{source}");
        });
    }
}

#[test]
fn an_argument_on_a_plain_element_is_flagged() {
    let source = r#"<input v-model:value="name">"#;
    with_transformed(source, |lowered, _, facts, _| {
        assert_eq!(lowered.diagnostics.len(), 1);
        assert_eq!(
            lowered.diagnostics[0].message.as_str(),
            vmodel::ARG_ON_ELEMENT_MESSAGE
        );
        let entries = facts.facts().model_faults.sorted_entries();
        assert_eq!(
            entries[0].1,
            &ModelAnalysis {
                fault: ModelFault::ArgOnElement,
            }
        );
    });
    assert_transformed_sound(source, "arg-on-element");
}

#[test]
fn a_component_argument_is_fine() {
    let source = r#"<Field v-model:title="doc.title"></Field>"#;
    with_transformed(source, |lowered, _, facts, _| {
        assert_eq!(lowered.diagnostics, vec![]);
        assert!(facts.facts().model_faults.is_empty());
    });
}

#[test]
fn the_on_scope_check_wins_over_the_argument_check() {
    // The legacy order: on-scope first, one fault per model.
    let source = r#"<li v-for="item in xs"><input v-model:value="item"></li>"#;
    with_transformed(source, |lowered, _, facts, _| {
        assert_eq!(lowered.diagnostics.len(), 1);
        assert_eq!(
            lowered.diagnostics[0].message.as_str(),
            vmodel::ON_SCOPE_MESSAGE
        );
        let entries = facts.facts().model_faults.sorted_entries();
        assert_eq!(
            entries[0].1,
            &ModelAnalysis {
                fault: ModelFault::OnScope,
            }
        );
    });
}

#[test]
fn a_valid_model_leaves_no_fact_entry() {
    // Sparse-table discipline: entries only for models the legacy lane
    // would remove.
    let source = r#"<input v-model.trim="draft.note">"#;
    with_transformed(source, |lowered, _, facts, _| {
        assert_eq!(lowered.diagnostics, vec![]);
        assert!(facts.facts().model_faults.is_empty());
    });
}

#[test]
fn the_scope_closes_with_its_region() {
    // A model after the loop is outside the loop's scope.
    let source = r#"<div><p v-for="item in xs">{{ item }}</p><input v-model="item"></div>"#;
    with_transformed(source, |lowered, _, _, _| {
        assert_eq!(lowered.diagnostics, vec![]);
    });
    assert_transformed_sound(source, "scope-closes");
}

#[test]
fn the_pass_is_total_over_malformed_inputs() {
    for (name, source) in [
        ("no-expression", r#"<input v-model>"#),
        ("model-on-outlet", r#"<slot v-model="x"></slot>"#),
        ("dynamic-argument", r#"<Comp v-model:[k]="x"></Comp>"#),
        ("empty", ""),
    ] {
        assert_transformed_sound(source, name);
    }
}

#[test]
fn a_pattern_for_alias_declares_every_bound_name() {
    // Vue's `addIdentifiers` registers each name a destructuring value,
    // key or index alias binds, as the slot-scope frame does.
    for (name, source) in [
        (
            "value",
            r#"<li v-for="{ row } in xs"><input v-model="row"></li>"#,
        ),
        (
            "parenthesized",
            r#"<li v-for="({ row }, i) in xs"><input v-model="row"></li>"#,
        ),
        (
            "key",
            r#"<li v-for="(v, { row }) in xs"><input v-model="row"></li>"#,
        ),
        (
            "index",
            r#"<li v-for="(v, k, { row }) in xs"><input v-model="row"></li>"#,
        ),
        (
            "array-rest",
            r#"<li v-for="[a, ...row] in xs"><input v-model="row"></li>"#,
        ),
        (
            "nested-default",
            r#"<li v-for="{ a: { row = 1 } } in xs"><input v-model="row"></li>"#,
        ),
    ] {
        with_transformed(source, |lowered, _, facts, _| {
            let messages = lowered
                .diagnostics
                .iter()
                .map(|diagnostic| diagnostic.message.as_str())
                .collect::<Vec<_>>();
            assert_eq!(messages, [vmodel::ON_SCOPE_MESSAGE], "{name}");
            let faults = facts
                .facts()
                .model_faults
                .sorted_entries()
                .into_iter()
                .map(|(_, fact)| fact.fault)
                .collect::<Vec<_>>();
            assert_eq!(faults, [ModelFault::OnScope], "{name}");
        });
        assert_transformed_sound(source, name);
    }
}

#[test]
fn a_pattern_for_alias_leaves_other_reads_valid() {
    for source in [
        r#"<li v-for="{ item: row } in xs"><input v-model="item"></li>"#,
        r#"<li v-for="{ row = draft } in xs"><input v-model="draft"></li>"#,
        r#"<li v-for="{ row } in xs"><input v-model="row.value"></li>"#,
        r#"<li v-for="{ rows } in xs"><input v-model="row"></li>"#,
    ] {
        with_transformed(source, |lowered, _, facts, _| {
            assert_eq!(lowered.diagnostics, vec![], "{source}");
            assert!(facts.facts().model_faults.is_empty(), "{source}");
        });
    }
}
