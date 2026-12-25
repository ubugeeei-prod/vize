#![expect(clippy::string_slice, reason = "tests assert by panicking")]
#![expect(
    clippy::disallowed_macros,
    clippy::disallowed_types,
    reason = "test fixtures and insta snapshots use std strings and format"
)]
#![expect(
    dead_code,
    reason = "shared integration-test support: each test crate uses a subset"
)]
mod allowlist;
mod output;
use output::{first_diff, mismatch_window};
mod diagnosed;
mod n8n_packets;
mod sfc_inputs;

use std::{collections::BTreeMap, fs};

use davinci_test_support::corpus::CorpusSweep;
use sfc_inputs::{binding_table, sfc_bindings, sfc_is_ts};
use vize_atelier_core::options::CodegenMode;
use vize_compiler_emitter::targets::dom::artifact::{
    DomEmitMode, DomEmitOptions, EmitError, emit_dom_source_patch_facts_observed_with_options,
};
use vize_compiler_sfc::{SfcParseOptions, parse_sfc};
use vize_compiler_vdom::errors::ErrorCode;
use vize_compiler_vdom::{DomCompilerOptions, compile_template_legacy_with_options};
use vize_ir_l1_to_l2::LegacyCaps;
use vize_shared_lib::Allocator;

/// Which shipped-lane option surface the comparison runs under.
#[derive(Clone, Copy)]
pub enum Lane {
    /// `compile_template` defaults.
    Default,
    /// `prefix_identifiers: true` on both sides (P2-11 installment 85).
    Prefixed,
    /// Module mode + `prefix_identifiers` + the SFC's own binding metadata
    /// (non-inline) + its own `is_ts` on both sides (P2-11 installments
    /// 86 and 87): the dev-server shape of a `<script setup>` component.
    Bindings,
}

pub use allowlist::old_lane_skip_is_allowed;

#[derive(Default)]
pub struct Report {
    pub files: u64,
    pub unreadable_count: u64,
    pub parsed: u64,
    pub templates: u64,
    pub compared: u64,
    pub diagnosed_compared: u64,
    pub old_error_skips: u64,
    pub s2_refusal_count: u64,
    pub divergence_count: u64,
    pub patch_fact_compared: u64,
    pub patch_fact_entries: u64,
    pub old_error_codes: Vec<ErrorCode>,
    pub old_error_reasons: BTreeMap<String, u64>,
    pub unreadable: Vec<String>,
    pub old_error_samples: Vec<String>,
    pub unexpected_old_error_skips: u64,
    pub unexpected_old_error_samples: Vec<String>,
    pub s2_refusal_reasons: BTreeMap<&'static str, u64>,
    pub s2_refusal_samples: BTreeMap<&'static str, Vec<String>>,
    pub s2_refusals: Vec<String>,
    pub divergences: Vec<String>,
}

pub fn compare_sweep(sweep: &CorpusSweep) -> Report {
    compare_sweep_lane(sweep, Lane::Default)
}

pub fn compare_sweep_lane(sweep: &CorpusSweep, lane: Lane) -> Report {
    let mut report = Report::default();
    for file in &sweep.files {
        let source = match fs::read_to_string(file) {
            Ok(source) => source,
            Err(error) => {
                report.unreadable_count += 1;
                if report.unreadable.len() < 20 {
                    report
                        .unreadable
                        .push(format!("{}: {error}", file.display()));
                }
                continue;
            }
        };
        let context = file.to_string_lossy();
        compare_sfc_template_lane(context.as_ref(), &source, &mut report, lane);
    }
    report
}

/// `extract_component_name`: the filename's stem, or `anonymous` without one.
fn component_name_of(path: &str) -> std::string::String {
    std::path::Path::new(path)
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("anonymous")
        .to_owned()
}

pub fn compare_sfc_template(name: &str, source: &str, report: &mut Report) {
    compare_sfc_template_lane(name, source, report, Lane::Default)
}

pub fn compare_sfc_template_lane(name: &str, source: &str, report: &mut Report, lane: Lane) {
    report.files += 1;
    let Ok(descriptor) = parse_sfc(source, SfcParseOptions::default()) else {
        return;
    };
    report.parsed += 1;
    let Some(template) = descriptor.template.as_ref() else {
        return;
    };
    report.templates += 1;
    let bindings = match lane {
        Lane::Bindings => match sfc_bindings(&descriptor) {
            Ok(bindings) => bindings,
            Err(reason) => {
                report.old_error_skips += 1;
                *report.old_error_reasons.entry(reason).or_default() += 1;
                return;
            }
        },
        Lane::Default | Lane::Prefixed => None,
    };
    let table = bindings.as_ref().map(binding_table);
    // `compile_template_block` derives `is_ts` from the script blocks' lang.
    let is_ts = matches!(lane, Lane::Bindings) && sfc_is_ts(&descriptor);
    // `extract_component_name`: the SFC filename's stem.
    let component_name = matches!(lane, Lane::Bindings).then(|| component_name_of(name));

    // Force the independent legacy lane: ordinary compile_template* now routes
    // through L2. Historically renaming the native CreateElementVNode alias
    // left this sweep at compared=12062 divergences=0: L2 against itself.
    let old_allocator = Allocator::new();
    let (_, errors, old) = match lane {
        Lane::Default => compile_template_legacy_with_options(
            &old_allocator,
            &template.content,
            DomCompilerOptions::default(),
        ),
        Lane::Prefixed => compile_template_legacy_with_options(
            &old_allocator,
            &template.content,
            DomCompilerOptions {
                prefix_identifiers: true,
                ..Default::default()
            },
        ),
        Lane::Bindings => compile_template_legacy_with_options(
            &old_allocator,
            &template.content,
            DomCompilerOptions {
                mode: CodegenMode::Module,
                prefix_identifiers: true,
                is_ts,
                component_name: component_name
                    .as_ref()
                    .map(|name| vize_shared_lib::String::from(name.as_str())),
                binding_metadata: bindings.clone(),
                ..Default::default()
            },
        ),
    };
    let blocking_errors: Vec<_> = errors
        .iter()
        .filter(|error| !error.is_recoverable())
        .collect();
    if !blocking_errors.is_empty() {
        if matches!(lane, Lane::Default)
            && let Some(result) = diagnosed::compare(
                source,
                &template.content,
                &errors,
                &format!("{}\n{}", old.preamble, old.code),
            )
        {
            match result {
                Ok(()) => {
                    report.compared += 1;
                    report.diagnosed_compared += 1;
                }
                Err(error) => {
                    report.divergence_count += 1;
                    report.divergences.push(format!("{name}: {error}"));
                }
            }
            return;
        }
        report.old_error_skips += 1;
        for error in &blocking_errors {
            *report
                .old_error_reasons
                .entry(format!("{:?}", error.code))
                .or_default() += 1;
        }
        if report.old_error_codes.len() < 20 {
            report
                .old_error_codes
                .extend(blocking_errors.iter().map(|error| error.code));
        }
        if report.old_error_samples.len() < 20 {
            report.old_error_samples.push(format!(
                "{name}: {} old-lane blocking errors: {blocking_errors:?}",
                blocking_errors.len()
            ));
        }
        let actual_codes = blocking_errors
            .iter()
            .map(|error| format!("{:?}", error.code))
            .collect::<Vec<_>>();
        // Under `prefix_identifiers` the shipped lane parses every expression
        // (JS dialect, no `is_ts`), so TypeScript-syntax templates fail with
        // the non-recoverable `InvalidExpression`; those skips are the lane's
        // own admission boundary, not corpus drift.
        let prefixed_ts_skip = matches!(lane, Lane::Prefixed)
            && actual_codes.iter().all(|code| code == "InvalidExpression");
        if !prefixed_ts_skip && !old_lane_skip_is_allowed(name, &actual_codes) {
            report.unexpected_old_error_skips += 1;
            if report.unexpected_old_error_samples.len() < 20 {
                report.unexpected_old_error_samples.push(format!(
                    "{name}: unexpected old-lane blocking errors: {blocking_errors:?}"
                ));
            }
        }
        return;
    }
    let old_codegen = old;
    let old = format!("{}\n{}", old_codegen.preamble, old_codegen.code);

    let new_allocator = Allocator::new();
    let default_options = DomEmitOptions::DEFAULT;
    let prefixed_options = DomEmitOptions {
        prefix_identifiers: true,
        ..DomEmitOptions::DEFAULT
    };
    let binding_options = DomEmitOptions {
        mode: DomEmitMode::Module,
        prefix_identifiers: true,
        is_ts,
        component_name: component_name.as_deref(),
        bindings: table.as_ref(),
        ..DomEmitOptions::DEFAULT
    };
    let emitted = match lane {
        Lane::Default => emit_dom_source_patch_facts_observed_with_options(
            &new_allocator,
            &template.content,
            LegacyCaps::VUE3,
            &default_options,
        ),
        Lane::Prefixed => emit_dom_source_patch_facts_observed_with_options(
            &new_allocator,
            &template.content,
            LegacyCaps::VUE3,
            &prefixed_options,
        ),
        Lane::Bindings => emit_dom_source_patch_facts_observed_with_options(
            &new_allocator,
            &template.content,
            LegacyCaps::VUE3,
            &binding_options,
        ),
    };
    let (lane_name, options) = match lane {
        Lane::Default => ("default", &default_options),
        Lane::Prefixed => ("prefixed", &prefixed_options),
        Lane::Bindings => ("bindings", &binding_options),
    };
    n8n_packets::retain_compile(
        (name, source, &template.content, lane_name),
        options,
        &old_codegen,
        &errors,
        &emitted,
    );
    let new = match emitted {
        Ok(observed) => {
            report.patch_fact_compared += 1;
            report.patch_fact_entries += observed.materialized_entries as u64;
            observed.emit.assembled()
        }
        Err(error) => {
            report.s2_refusal_count += 1;
            let reason = refusal_reason(&error);
            *report.s2_refusal_reasons.entry(reason).or_default() += 1;
            let samples = report.s2_refusal_samples.entry(reason).or_default();
            if samples.len() < 5 {
                samples.push(format!("{name}: {error:?}"));
            }
            if report.s2_refusals.len() < 20 {
                report.s2_refusals.push(format!("{name}: {error:?}"));
            }
            return;
        }
    };

    report.compared += 1;
    if old != new {
        report.divergence_count += 1;
        if report.divergences.len() < 20 {
            report.divergences.push(format!(
                "{name}: old_len={} new_len={} first_diff={} old_window={} new_window={}",
                old.len(),
                new.len(),
                first_diff(&old, &new),
                mismatch_window(&old, &new),
                mismatch_window(&new, &old)
            ));
        }
    }
}

fn refusal_reason(error: &EmitError) -> &'static str {
    error.reason().map_or("diagnostics", |reason| reason.code())
}

pub fn assert_empty(label: &str, values: &[String]) {
    assert!(values.is_empty(), "{label}:\n{}", values.join("\n"));
}

pub fn assert_clean_corpus(report: &Report) {
    assert!(
        report.unreadable_count == 0
            && report.unexpected_old_error_skips == 0
            && report.s2_refusal_count == 0
            && report.divergence_count == 0
            && report.patch_fact_entries > 0,
        "corpus unreadable files ({}):\n{}\n\ncorpus old-lane error skips ({}) by reason {:?}:\n{}\n\nunexpected old-lane error skips ({}):\n{}\n\ncorpus L2 refusals ({}) by reason {:?}:\n{}\n\ncorpus divergences ({}):\n{}\n\ncorpus patch facts: compared={} materialized_entries={}",
        report.unreadable_count,
        report.unreadable.join("\n"),
        report.old_error_skips,
        report.old_error_reasons,
        report.old_error_samples.join("\n"),
        report.unexpected_old_error_skips,
        report.unexpected_old_error_samples.join("\n"),
        report.s2_refusal_count,
        report.s2_refusal_reasons,
        report.s2_refusals.join("\n"),
        report.divergence_count,
        report.divergences.join("\n"),
        report.patch_fact_compared,
        report.patch_fact_entries,
    );
}
