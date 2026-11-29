//! Opt-in input custody for a failed constructor, before its cleanup guard runs.

#![expect(
    clippy::disallowed_types,
    reason = "diagnostic callbacks share bounded events across Corsa transport threads"
)]

use corsa::{
    CorsaEvent, CorsaObserver, SharedObserver,
    api::{ApiProfileEvent, ApiProfiler, ApiSpawnConfig, SharedProfiler},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use vize_l0::ToCompactString;

pub(super) struct Inputs<'a> {
    pub filename: &'a str,
    pub source: Option<&'a str>,
    pub effective_config: Option<&'a Path>,
    pub executable: &'a Path,
    pub session_root: &'a Path,
    pub config: &'a Path,
    pub virtual_file: &'a Path,
}

struct State {
    root: PathBuf,
    session_root: PathBuf,
    config: PathBuf,
    virtual_file: PathBuf,
    effective_config: Option<PathBuf>,
    executable: PathBuf,
    source: Value,
    events: Mutex<Events>,
}

#[derive(Default)]
struct Events {
    rows: Vec<Value>,
    dropped: usize,
}

pub(super) struct InitializationEvidence(Option<Arc<State>>);

impl InitializationEvidence {
    pub(super) fn from_env(inputs: Inputs<'_>) -> Self {
        Self::new(
            std::env::var_os("VIZE_PATINA_FAILURE_EVIDENCE_DIR").map(PathBuf::from),
            inputs,
        )
    }

    fn new(root: Option<PathBuf>, inputs: Inputs<'_>) -> Self {
        Self(root.filter(|root| !root.as_os_str().is_empty()).map(|root| {
            Arc::new(State {
                root,
                session_root: inputs.session_root.to_path_buf(),
                config: inputs.config.to_path_buf(),
                virtual_file: inputs.virtual_file.to_path_buf(),
                effective_config: inputs.effective_config.map(Path::to_path_buf),
                executable: inputs.executable.to_path_buf(),
                source: json!({
                    "filename": inputs.filename,
                    "sha256": inputs.source.map(|source| digest(source.as_bytes())),
                    "bytes": inputs.source.map(str::len),
                    "authority": "exact caller-provided SFC text, or UNKNOWN when unavailable",
                    "workerPid": std::process::id(),
                    "shard": std::env::var("VIZE_UI_SFC_LINT_SHARD").ok(),
                }),
                events: Mutex::new(Events::default()),
            })
        }))
    }

    pub(super) fn configure(&self, mut config: ApiSpawnConfig) -> ApiSpawnConfig {
        if let Some(state) = &self.0 {
            state.record(json!({
                "kind":"spawn-config", "mode":vize_l0::cstr!("{:?}", config.mode),
                "cwd":config.command.cwd(), "executable":config.command.executable(),
                "requestTimeoutNs":config.request_timeout.map(|time| time.as_nanos().to_compact_string()),
                "shutdownTimeoutNs":config.shutdown_timeout.as_nanos().to_compact_string(),
                "runExternalCode":config.run_external_code,
            }));
            config.observer = Some(Arc::new(Observer {
                state: state.clone(),
                previous: config.observer.take(),
            }));
            config.profiler = Some(Arc::new(Profiler {
                state: state.clone(),
                previous: config.profiler.take(),
            }));
        }
        config
    }

    pub(super) fn completed(&self, stage: &str) {
        if let Some(state) = &self.0 {
            state.record(json!({"kind":"constructor", "stage":stage, "outcome":"completed"}));
        }
    }

    pub(super) fn failure(&self, stage: &str, error: &str) {
        if let Some(state) = &self.0 {
            state.record(json!({"kind":"constructor", "stage":stage, "outcome":"failed"}));
            // No observational I/O failure may replace the constructor error.
            let _ = state.retain(stage, error);
        }
    }
}

impl State {
    fn record(&self, mut row: Value) {
        if let Ok(mut events) = self.events.lock() {
            if events.rows.len() < 128 {
                if let Some(object) = row.as_object_mut() {
                    object.insert("observedAtUnixMs".into(), json!(unix_ms()));
                }
                events.rows.push(row);
            } else {
                events.dropped += 1;
            }
        }
    }

    fn retain(&self, stage: &str, error: &str) -> std::io::Result<()> {
        let (events, dropped) = self.events.lock().map_or((None, None), |events| {
            (Some(events.rows.clone()), Some(events.dropped))
        });
        let packet = json!({
            "schema":"vize.patina.session-init-failure", "version":1,
            "sourceRevision":std::env::var("GITHUB_SHA").ok(),
            "runId":std::env::var("GITHUB_RUN_ID").ok(),
            "runAttempt":std::env::var("GITHUB_RUN_ATTEMPT").ok(),
            "source":self.source, "sessionRoot":self.session_root,
            "error":error, "failedStage":stage, "observedAtUnixMs":unix_ms(),
            "generatedConfig":file_bytes(&self.config),
            "primedVirtualInput":file_bytes(&self.virtual_file),
            "effectiveConfig":self.effective_config.as_deref().map(file_bytes),
            "providerAtFailure":file_identity(&self.executable),
            "events":events, "droppedEvents":dropped,
            "eventAuthority":"completed hook phases and constructor boundaries; no invented successful RPC/result or flush",
            "corsaChildPid":null, "corsaChildWaitStatus":null,
            "corsaChildSignal":null, "rpcFrameEndpoints":null,
            "providerLoadedImageIdentity":null,
            "completeProgramDependencyInputs":null,
            "nativeQualification":false, "lifecycleQualification":false,
        });
        let body = serde_json::to_vec_pretty(&packet).map_err(std::io::Error::other)?;
        fs::create_dir_all(&self.root)?;
        let name = self.session_root.file_name().unwrap_or_default();
        let mut destination = self.root.join(name);
        destination.set_extension("json");
        let mut output = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(destination)?;
        output.write_all(&body)?;
        output.write_all(b"\n")
    }
}

struct Observer {
    state: Arc<State>,
    previous: Option<SharedObserver>,
}

impl CorsaObserver for Observer {
    fn on_event(&self, event: &CorsaEvent) {
        self.state
            .record(json!({"kind":"corsa-event", "event":vize_l0::cstr!("{event:?}")}));
        if let Some(previous) = &self.previous {
            previous.on_event(event);
        }
    }
}

struct Profiler {
    state: Arc<State>,
    previous: Option<SharedProfiler>,
}

impl ApiProfiler for Profiler {
    fn on_profile(&self, event: &ApiProfileEvent) {
        self.state.record(json!({
            "kind":"corsa-profile", "method":event.method.as_str(),
            "transport":event.transport.as_str(), "phase":event.phase.as_str(),
            "durationNs":event.duration.as_nanos().to_compact_string(),
            "outcome":"UNKNOWN; hook phase does not report request success",
        }));
        if let Some(previous) = &self.previous {
            previous.on_profile(event);
        }
    }
}

fn unix_ms() -> Option<u128> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|time| time.as_millis())
}

fn digest(bytes: &[u8]) -> std::string::String {
    hexadecimal(Sha256::digest(bytes))
}

fn hexadecimal(bytes: impl IntoIterator<Item = u8>) -> std::string::String {
    let mut text = std::string::String::with_capacity(64);
    for byte in bytes {
        text.push_str(vize_l0::cstr!("{byte:02x}").as_str());
    }
    text
}

fn file_bytes(path: &Path) -> Value {
    match fs::read(path) {
        Ok(bytes) => json!({"path":path, "sha256":digest(&bytes), "bytes":bytes}),
        Err(error) => json!({"path":path, "unavailable":error.to_compact_string()}),
    }
}

fn file_identity(path: &Path) -> Value {
    let observed = || -> std::io::Result<Value> {
        let mut file = fs::File::open(path)?;
        let metadata = file.metadata()?;
        let mut hash = Sha256::new();
        let mut block = [0u8; 65536];
        loop {
            let size = file.read(&mut block)?;
            if size == 0 {
                break;
            }
            let bytes = block
                .get(..size)
                .ok_or_else(|| std::io::Error::other("provider read exceeded buffer"))?;
            hash.update(bytes);
        }
        Ok(json!({
            "path":path, "realpath":fs::canonicalize(path).ok(),
            "bytes":metadata.len(), "sha256":hexadecimal(hash.finalize()),
            "authority":"file opened after constructor failure; executed/loaded bytes UNKNOWN",
        }))
    };
    observed().unwrap_or_else(|error| json!({"path":path, "unavailable":error.to_compact_string()}))
}

#[cfg(test)]
mod tests;
