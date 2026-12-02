//! Shared genuine request windows. Wire construction is always outside them.

use davinci_harness::{alloc, instruction};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{hint::black_box, time::Instant};

pub const SCHEMA: &str = "vize.l3-owner-perf.v1";
pub const ALLOCATOR: &str = "CountingAllocator<System>";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Packet {
    D,
    S,
    Q,
}

impl Packet {
    pub fn name(self) -> &'static str {
        match self {
            Self::D => "D",
            Self::S => "S",
            Self::Q => "Q",
        }
    }

    pub fn lower(self) -> &'static str {
        match self {
            Self::D => "d",
            Self::S => "s",
            Self::Q => "q",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CellSpec {
    pub id: String,
    pub packet: Packet,
    pub repetitions: u32,
    pub input: Value,
    pub options: Value,
    pub window: String,
}

pub trait Output {
    /// Lossless public products, excluding process-global identity numbers.
    /// Raw identity numbers/relations are retained in the typed work receipt.
    fn wire(&self) -> Value;
}

pub trait Request {
    type Output<'a>: Output
    where
        Self: 'a;

    /// Returns the actual product, possibly borrowing a freshly created arena.
    fn request(&mut self) -> Self::Output<'_>;

    /// Called after the returned borrow drops. Fresh arenas/documents are
    /// released inside time and outside allocation/instruction observations.
    fn release_returned_resources(&mut self) {}

    /// Restore the declared initial scenario after the untimed preflight.
    /// This is explicit setup; wire serialization never changes cache state.
    fn reset_after_preflight(&mut self) {}

    /// A separate genuine replay. Its provenance must be explicit and it must
    /// not stand in for the actual returned output or unobservable counters.
    fn work_witness(&self) -> Value;
}

pub trait CaseRunner {
    fn run<R: Request>(&mut self, spec: &CellSpec, request: &mut R) -> Result<(), String>;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Time,
    Observe,
    Instruction,
}

impl Mode {
    pub fn name(self) -> &'static str {
        match self {
            Self::Time => "time",
            Self::Observe => "observe",
            Self::Instruction => "instruction",
        }
    }
}

pub fn sha256_bytes(bytes: &[u8]) -> String {
    let mut result = String::with_capacity(64);
    for byte in Sha256::digest(bytes) {
        use std::fmt::Write;
        write!(&mut result, "{byte:02x}").expect("digest writes to owned string");
    }
    result
}

pub fn canonical_json(value: &Value) -> String {
    match value {
        Value::Null | Value::Bool(_) | Value::String(_) => value.to_string(),
        Value::Number(number) => {
            assert!(
                number.is_i64() || number.is_u64(),
                "wire forbids floating point"
            );
            number.to_string()
        }
        Value::Array(items) => {
            let parts: Vec<_> = items.iter().map(canonical_json).collect();
            format!("[{}]", parts.join(","))
        }
        Value::Object(object) => {
            let mut keys: Vec<_> = object.keys().collect();
            keys.sort_unstable();
            let parts: Vec<_> = keys
                .into_iter()
                .map(|key| {
                    format!(
                        "{}:{}",
                        serde_json::to_string(key).expect("string serializes"),
                        canonical_json(object.get(key).expect("actual key"))
                    )
                })
                .collect();
            format!("{{{}}}", parts.join(","))
        }
    }
}

pub fn hash_json(value: &Value) -> String {
    sha256_bytes(canonical_json(value).as_bytes())
}

fn invoke<'a, R: Request>(request: &'a mut R) -> R::Output<'a> {
    request.request()
}

pub fn instruction_id(spec: &CellSpec) -> String {
    let cell: String = spec
        .id
        .chars()
        .map(|character| {
            if character.is_ascii_lowercase() || character.is_ascii_digit() {
                character
            } else {
                '_'
            }
        })
        .collect();
    format!("l3_owner_{}_{}_s0", spec.packet.lower(), cell)
}

fn window(spec: &CellSpec, returned: bool) -> Result<String, String> {
    match spec.window.as_str() {
        "whole-request" | "prepared-compact-lookup" => Ok(format!(
            "{}-{}",
            spec.window,
            if returned { "return" } else { "with-drop" }
        )),
        _ => Err(format!("unreviewed window {}", spec.window)),
    }
}

pub struct Runner {
    mode: Mode,
}

impl Runner {
    pub fn new(mode: Mode) -> Self {
        Self { mode }
    }
}

impl CaseRunner for Runner {
    fn run<R: Request>(&mut self, spec: &CellSpec, request: &mut R) -> Result<(), String> {
        if !(1..=100_000).contains(&spec.repetitions) {
            return Err(format!("unbounded repetitions for {}", spec.id));
        }
        // Exact preflight output, then release its returned resources. This
        // warms only the explicitly declared process-global machinery.
        let before = request.request();
        let preflight = before.wire();
        black_box(&before);
        drop(before);
        request.release_returned_resources();
        request.reset_after_preflight();

        let (wire, metric) = match self.mode {
            Mode::Time => {
                let started = Instant::now();
                for _ in 0..spec.repetitions {
                    let output = request.request();
                    black_box(&output);
                    drop(output);
                    request.release_returned_resources();
                }
                let elapsed = u64::try_from(started.elapsed().as_nanos())
                    .map_err(|_| "elapsed duration overflow".to_owned())?;
                let output = request.request();
                let wire = output.wire();
                drop(output);
                request.release_returned_resources();
                (
                    wire,
                    json!({"window":window(spec,false)?, "elapsed_ns":elapsed}),
                )
            }
            Mode::Observe => {
                if !alloc::is_installed() {
                    return Err("genuine counting System allocator not installed".to_owned());
                }
                let before = alloc::stats();
                // Consume this reborrow in an FnOnce closure. The real output
                // can safely retain its arena/case borrow after window return.
                let borrowed = Some(&mut *request);
                let (output, metrics) = alloc::measure_returning(move || {
                    invoke(borrowed.expect("single measured request"))
                });
                let after = alloc::stats();
                let metrics =
                    metrics.ok_or_else(|| "missing real allocation metrics".to_owned())?;
                let live_delta = i128::from(after.live_bytes) - i128::from(before.live_bytes);
                let live_delta = i64::try_from(live_delta)
                    .map_err(|_| "live-byte delta outside signed64 range".to_owned())?;
                let wire = output.wire();
                drop(output);
                request.release_returned_resources();
                (
                    wire,
                    json!({"window":window(spec,true)?, "alloc_calls":metrics.calls,
                        "peak_bytes_over_start":metrics.peak_bytes_over_start,
                        "live_bytes_over_start":live_delta}),
                )
            }
            Mode::Instruction => {
                let id = instruction_id(spec);
                let borrowed = Some(&mut *request);
                let output = instruction::measure(&id, move || {
                    invoke(borrowed.expect("single instruction request"))
                });
                let wire = output.wire();
                drop(output);
                request.release_returned_resources();
                instruction::record(&id, &spec.id, &window(spec, true)?);
                (wire, json!({"window":window(spec,true)?, "id":id}))
            }
        };
        if wire != preflight {
            return Err(format!(
                "{} actual returned/post-time wire changed",
                spec.id
            ));
        }
        // Called only after actual output wire has been collected. Q witnesses
        // validate their replay reports against that actual output.
        let work = request.work_witness();
        let case = json!({"schema":SCHEMA,"type":"case","packet":spec.packet,
            "cell_id":spec.id,"input":spec.input,"input_sha256":hash_json(&spec.input),
            "options":spec.options,"options_sha256":hash_json(&spec.options),
            "work":work,"work_sha256":hash_json(&work)});
        let sample = json!({"schema":SCHEMA,"type":"sample","packet":spec.packet,
            "cell_id":spec.id,"ordinal":0,"repetitions":if self.mode==Mode::Time {spec.repetitions}else{1},
            "mode":self.mode.name(),"wire":wire,"wire_sha256":hash_json(&wire),"metric":metric});
        println!("{}", canonical_json(&case));
        println!("{}", canonical_json(&sample));
        Ok(())
    }
}
