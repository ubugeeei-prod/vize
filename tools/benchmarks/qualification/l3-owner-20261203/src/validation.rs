//! Correctness-only public requests, with no measurement window or metric.
//!
//! This runner does not call the performance runner, clocks, allocation probes,
//! instruction initialization, instruction measurement, or Valgrind helpers.
//! Native and instruction-feature build identities belong to the controller's
//! actual Cargo graph/artifact receipts, never a requested-measurement flag.
use crate::harness::{CaseRunner, CellSpec, Output, Packet, Request, canonical_json, hash_json};
use serde_json::json;
use std::collections::BTreeSet;

pub const SCHEMA: &str = "vize.l3-owner-preflight.v1";

/// Reject instruction/allocator-probe configuration even when its value is
/// empty or malformed. No instruction helper is called to interpret it.
pub fn reject_measurement_environment() -> Result<(), String> {
    for (key, _) in std::env::vars_os() {
        let key = key.to_string_lossy();
        if key.starts_with("VIZE_INSTRUCTION_")
            || key.starts_with("VIZE_ALLOCATION_")
            || key.starts_with("CALLGRIND_")
            || key.starts_with("VALGRIND_")
        {
            return Err(format!(
                "validate refuses measurement environment variable {key}"
            ));
        }
    }
    Ok(())
}

pub fn header(packet: Packet, cells_count: usize) {
    println!(
        "{}",
        canonical_json(&json!({"schema":SCHEMA,"type":"process","mode":"validate",
            "packet":packet,"cells_count":cells_count,
            "instruction_requested":false,"measurement_windows":0}))
    );
}

pub struct ValidationRunner {
    packet: Packet,
    completed: BTreeSet<String>,
}

impl ValidationRunner {
    pub fn new(packet: Packet) -> Self {
        Self {
            packet,
            completed: BTreeSet::new(),
        }
    }

    pub fn finish(&self, expected: &[CellSpec]) -> Result<(), String> {
        let expected: BTreeSet<_> = expected.iter().map(|spec| spec.id.clone()).collect();
        if self.completed != expected {
            return Err("validate did not complete every declared cell exactly once".to_owned());
        }
        Ok(())
    }
}

impl CaseRunner for ValidationRunner {
    fn run<R: Request>(&mut self, spec: &CellSpec, request: &mut R) -> Result<(), String> {
        if spec.packet != self.packet || self.completed.contains(&spec.id) {
            return Err("validate refuses a foreign or repeated cell".to_owned());
        }
        // Exercise the genuine public request and retain every returned field.
        // Drop the borrowed response before releasing an owning arena/document.
        let output = request.request();
        let preflight = output.wire();
        drop(output);
        request.release_returned_resources();
        request.reset_after_preflight();

        // Execute the reset scenario directly: there is no measurement wrapper,
        // repetition loop, timer, allocator snapshot, or instruction helper.
        let output = request.request();
        let wire = output.wire();
        drop(output);
        request.release_returned_resources();
        if wire != preflight {
            return Err(format!("{} reset/public validation wire changed", spec.id));
        }
        // Existing witnesses replay real owning APIs and compare their complete
        // results with the actual response above. Host identity receipts retain
        // real raw IDs; unavailable internal counters remain typed unavailable.
        let work = request.work_witness();
        let row = json!({"schema":SCHEMA,"type":"validation","packet":spec.packet,
            "cell_id":spec.id,"input":spec.input,"input_sha256":hash_json(&spec.input),
            "options":spec.options,"options_sha256":hash_json(&spec.options),
            "wire":wire,"wire_sha256":hash_json(&wire),
            "work":work,"work_sha256":hash_json(&work)});
        println!("{}", canonical_json(&row));
        self.completed.insert(spec.id.clone());
        Ok(())
    }
}
