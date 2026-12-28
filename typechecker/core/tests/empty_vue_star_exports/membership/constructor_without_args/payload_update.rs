//! Authenticate the complete new payload family before reading frozen history.
use super::support;
use serde_json::{Value, json};
use std::fs;

mod authored_component_infer;
mod canon_leftovers;
mod check_mode_generator;
mod checker_augmentations;
mod closed_emit_factory;
mod component_display_source;
mod component_export_memmem;
mod component_hover_gaps;
mod component_listener_keys;
mod constructor_emit_export;
mod constructor_export;
mod constructor_noinfer_return;
mod contributor_template_contracts;
mod current_loose_emit;
mod dashed_attribute_camel;
mod default_export_projection;
mod dependency_ownership;
mod dom_property_shared_types;
mod emit_member_infer;
mod emit_overload_stall;
mod emit_overload_window;
mod emit_overloads;
mod emit_props_block_scope;
mod emit_props_twins;
mod emits_binding_name;
mod entry_package_exports;
mod extra_fallthrough_keys;
mod extra_keys_policy;
mod fallthrough_key_witness;
mod fallthrough_spread_values;
mod forwarded_slot_exports;
mod generic_constructor_bound_instance;
mod generic_event_specialization;
mod generic_hoisted_alias;
mod generic_slot_payload;
mod global_html_element_contracts;
mod guarded_inference_arrow;
mod input_channels;
mod installed_wrapper_props;
mod instance_input_keys;
mod instance_props;
mod instance_spread_probe;
mod integrated_source;
mod island_raw_props;
mod jsx_exact_keys;
mod jsx_required_keys;
mod jsx_shared_helpers;
mod jsx_union_spread;
mod lib_type_qualification;
mod lib_type_qualification_listeners;
mod lib_type_shadowing_audit;
mod library_generic_slots;
mod library_kebab_listeners;
mod library_props_fallthrough;
mod library_slot_inference;
mod listener_contract;
mod listener_relations;
mod loose_emit_sdk;
mod named_component;
mod native_attribute_names;
mod native_content_mapper_launch;
mod native_fallthrough_keys;
mod normal_script_emits;
mod private_emit_sdk;
mod projection_text_buffer;
mod prop_value_or;
mod props_fallback_segment;
mod public_base_keys;
mod public_instance;
mod required_keys_short_circuit;
mod runtime_prop_call;
mod shared_kebab_case;
mod shared_usage_contracts;
mod shared_usage_gates;
mod static_emit_gate;
mod strict_extra_keys;
mod template_ref_targets;
mod template_ref_unwrap;
mod union_host_slot_payload;
mod unowned_owned_keys;
mod usage_helpers;
mod with_defaults_undefined;
mod wrapper_props;

const RECORD: &str = "malformed-membership/slot-provider-payload-update-11027.json";
const PATHS: [&str; 11] = [
    "npm/cli/virtual-ts.d.ts",
    "npm/cli/virtual-ts.d.mts",
    "npm/cli/virtual-ts.d.cts",
    "npm/cli/virtual-ts-globals.d.ts",
    "npm/cli/virtual-ts-patterns.d.ts",
    "npm/cli/content-mapper-helpers.d.ts",
    "npm/cli/content-mapper-helpers.d.mts",
    "npm/cli/content-mapper-helpers.d.cts",
    "npm/cli/generated/content-mapper-types.d.ts",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/slot-payload.d.ts.txt",
    "crates/vize_canon/src/virtual_ts/helpers/declarations/shared-slot-payload.d.ts.txt",
];

/// Every caller reads the same authenticated record; authenticate it once.
fn load() -> Value {
    static LOADED: std::sync::OnceLock<Value> = std::sync::OnceLock::new();
    LOADED.get_or_init(load_uncached).clone()
}

fn load_uncached() -> Value {
    let bytes = fs::read(support::corpus().join(RECORD)).unwrap();
    assert_eq!(
        support::hash(&bytes),
        "0a71c5c21535e50d02df527e6c00267dfd8b44bfc0d63c37c49a55d67ab1166c"
    );
    let update: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(update["version"], 1);
    assert_eq!(update["kind"], "exact-slot-provider-payload-source-inverse");
    assert_eq!(update["issue"], 11027);
    assert_eq!(
        update["sourceRevision"],
        "35c9246e926966cd98582401cb4f1a9281b07ce3"
    );
    assert_eq!(
        update["beforeSourceRevision"],
        "be8aa8108652c10b7eb02d963e8862fcae6b542c"
    );
    assert_eq!(update["nativeAcceptanceCredit"], false);
    assert_eq!(
        update["physicalFilesRole"],
        "actual-current-nine-file-public-package-and-two-canonical-assets"
    );
    assert_eq!(
        update["logicalPreambleRole"],
        "source-composition-prediction-checked-against-compiled-constant-by-native-tests"
    );
    assert_eq!(
        update["frozenConstructorRecordSha256"],
        "d46c4c1fc777809b9a82c3917020ac14f823f4ad894777043c54a2d55c342a02"
    );
    assert_eq!(
        update["frozenLayoutRecordSha256"],
        "fa2f6b2369276268c1c4be5ccdc68e5053a732166e8ad42198e77a2daccd7cdc"
    );
    let files = update["files"].as_array().unwrap();
    assert_eq!(files.len(), PATHS.len());
    for (index, (file, path)) in files.iter().zip(PATHS).enumerate() {
        assert_eq!(file["path"], path);
        assert_eq!(
            file["edits"].as_array().unwrap().len(),
            usize::from(index < 3 || index > 8)
        );
    }
    assert_eq!(
        update["logicalPreamble"]["path"],
        "vize_canon::virtual_ts::SHARED_PREAMBLE_DTS"
    );
    assert_eq!(update["logicalPreamble"]["beforeBytes"], 43_628);
    assert_eq!(
        update["logicalPreamble"]["beforeSha256"],
        "36165195867281533ce9cb085cc646e3dcac6aafe287e9fbc8f9aa71bf48908e"
    );
    update
}

fn previous(current: &str, record: &Value) -> String {
    assert_eq!(json!(current.len()), record["afterBytes"]);
    assert_eq!(
        support::hash(current.as_bytes()),
        record["afterSha256"].as_str().unwrap()
    );
    assert_eq!(current, record["afterWholeUtf8"].as_str().unwrap());
    let mut previous = current.to_owned();
    for edit in record["edits"].as_array().unwrap() {
        let before = edit["before"].as_str().unwrap();
        let after = edit["after"].as_str().unwrap();
        assert_ne!(before, after);
        assert!(!after.is_empty());
        assert_eq!(previous.matches(after).count(), 1);
        previous = previous.replacen(after, before, 1);
    }
    assert_eq!(previous, record["beforeWholeUtf8"].as_str().unwrap());
    assert_eq!(json!(previous.len()), record["beforeBytes"]);
    assert_eq!(
        support::hash(previous.as_bytes()),
        record["beforeSha256"].as_str().unwrap()
    );
    previous
}

/// Each path walks every inverse layer once per process; the chain is a pure
/// function of the checked-out file and the authenticated records.
pub(super) fn source_before(path: &str) -> String {
    type Bodies = std::sync::Mutex<std::collections::HashMap<String, String>>;
    static BEFORE: std::sync::OnceLock<Bodies> = std::sync::OnceLock::new();
    let bodies = BEFORE.get_or_init(Bodies::default);
    if let Some(body) = bodies.lock().unwrap().get(path) {
        return body.clone();
    }
    // Compute without the lock: inverse layers may reach other paths.
    let body = source_before_uncached(path);
    bodies.lock().unwrap().insert(path.to_owned(), body.clone());
    body
}

/// Only the eleven named files can be projected; every other source-cone
/// member is read unchanged and remains subject to its existing frozen hash.
fn source_before_uncached(path: &str) -> String {
    let actual = fs::read_to_string(support::dependency_owner(path)).unwrap();
    let Some(index) = PATHS.iter().position(|candidate| *candidate == path) else {
        return emit_overloads::source_before(path, actual);
    };
    let before_instance = if index < 3 {
        public_instance::source_before(path, &actual)
    } else {
        emit_overloads::source_before(path, actual)
    };
    previous(&before_instance, &load()["files"][index])
}

pub(super) fn preamble_before(current: &str) -> String {
    let previous_overloads = emit_overloads::preamble_before(current);
    previous(&previous_overloads, &load()["logicalPreamble"])
}

pub(super) fn retain_current(manifest: &mut Value, members: &mut [Value], current: &str) {
    let update = load();
    for path in PATHS {
        source_before(path);
    }
    let logical = &update["logicalPreamble"];
    preamble_before(current);
    let helper = members.get_mut(82).unwrap();
    assert_eq!(
        *helper,
        json!([
            "project/__vize_helpers.d.ts",
            logical["beforeBytes"],
            logical["beforeSha256"]
        ])
    );
    *helper = json!([
        "project/__vize_helpers.d.ts",
        current.len(),
        support::hash(current.as_bytes())
    ]);
    manifest["provenance"]["currentSlotProviderPayloadUpdate"] = update;
    canon_leftovers::retain_provenance(manifest);
    forwarded_slot_exports::retain_provenance(manifest);
    public_instance::retain_provenance(manifest);
    emit_overloads::retain_provenance(manifest);
    emit_overload_stall::retain_provenance(manifest);
    public_base_keys::retain_provenance(manifest);
    emit_props_twins::retain_provenance(manifest);
    required_keys_short_circuit::retain_provenance(manifest);
    extra_keys_policy::retain_provenance(manifest);
    checker_augmentations::retain_provenance(manifest);
    constructor_emit_export::retain_provenance(manifest);
    runtime_prop_call::retain_provenance(manifest);
    strict_extra_keys::retain_provenance(manifest);
    emit_overload_window::retain_provenance(manifest);
    current_loose_emit::retain_provenance(manifest);
    input_channels::retain_provenance(manifest);
    loose_emit_sdk::retain_provenance(manifest);
    private_emit_sdk::retain_provenance(manifest);
    generic_event_specialization::retain_provenance(manifest);
    integrated_source::retain_provenance(manifest);
    listener_relations::retain_provenance(manifest);
    dependency_ownership::retain_provenance(manifest);
    emit_member_infer::retain_provenance(manifest);
    entry_package_exports::retain_provenance(manifest);
    props_fallback_segment::retain_provenance(manifest);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn complete_current_package_and_compiled_preamble_reconstruct_frozen_inputs() {
        use davinci_test_support::golden_capture::capture_golden;
        use vize_typechecker::virtual_ts::{SHARED_PREAMBLE_DTS, SHARED_PREAMBLE_STRICT_DTS};
        capture_golden("SHARED_PREAMBLE_DTS", SHARED_PREAMBLE_DTS);
        capture_golden("SHARED_PREAMBLE_STRICT_DTS", SHARED_PREAMBLE_STRICT_DTS);
        let update = load();
        for (index, path) in PATHS.iter().enumerate() {
            assert_eq!(
                source_before(path),
                update["files"][index]["beforeWholeUtf8"].as_str().unwrap()
            );
        }
        assert_eq!(
            preamble_before(vize_typechecker::virtual_ts::SHARED_PREAMBLE_DTS),
            update["logicalPreamble"]["beforeWholeUtf8"]
                .as_str()
                .unwrap()
        );
    }

    #[test]
    fn missing_duplicate_foreign_and_extra_bytes_are_refused() {
        let update = load();
        for record in update["files"]
            .as_array()
            .unwrap()
            .iter()
            .chain(std::iter::once(&update["logicalPreamble"]))
        {
            let current = record["afterWholeUtf8"].as_str().unwrap();
            for changed in [
                format!("{current}\n"),
                format!("{current}{current}"),
                current.replacen("type ", "interface ", 1),
            ] {
                assert_ne!(changed, current);
                assert!(std::panic::catch_unwind(|| previous(&changed, record)).is_err());
            }
            for edit in record["edits"].as_array().unwrap() {
                let after = edit["after"].as_str().unwrap();
                for changed in [
                    current.replacen(after, "", 1),
                    current.replacen(after, edit["before"].as_str().unwrap(), 1),
                ] {
                    assert!(std::panic::catch_unwind(|| previous(&changed, record)).is_err());
                }
            }
        }
    }

    #[test]
    fn whole_body_hashes_and_exact_edit_inventory_are_required() {
        let update = load();
        let record = &update["logicalPreamble"];
        let current = record["afterWholeUtf8"].as_str().unwrap();
        for field in [
            "beforeBytes",
            "afterBytes",
            "beforeSha256",
            "afterSha256",
            "beforeWholeUtf8",
            "afterWholeUtf8",
        ] {
            let mut changed = record.clone();
            changed[field] = json!("unknown");
            assert!(std::panic::catch_unwind(|| previous(current, &changed)).is_err());
        }
        for edits in [
            json!([]),
            json!([record["edits"][0], record["edits"][0]]),
            json!([{ "before": "", "after": "" }]),
        ] {
            let mut changed = record.clone();
            changed["edits"] = edits;
            assert!(std::panic::catch_unwind(|| previous(current, &changed)).is_err());
        }
    }
}

pub(super) fn slot_resolver_source_before(path: &str, current: String) -> String {
    library_generic_slots::source_before(path, current)
}
