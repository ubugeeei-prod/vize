use super::{InitializationEvidence, Inputs};
use corsa::{
    CorsaEvent, CorsaObserver,
    api::{ApiMode, ApiProfileEvent, ApiProfilePhase, ApiProfiler, ApiSpawnConfig},
};
use serde_json::Value;
use std::{
    path::Path,
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
    time::Duration,
};

fn observation(root: &Path, output: Option<std::path::PathBuf>) -> InitializationEvidence {
    InitializationEvidence::new(
        output,
        Inputs {
            filename: "authored.vue",
            source: Some("abc"),
            effective_config: Some(&root.join("effective.json")),
            executable: &root.join("provider"),
            session_root: &root.join("session-12-7"),
            config: &root.join("session-12-7/tsconfig.json"),
            virtual_file: &root.join("session-12-7/authored.vue.patina.ts"),
        },
    )
}

fn fixture(root: &Path) {
    std::fs::create_dir(root.join("session-12-7")).unwrap();
    std::fs::write(
        root.join("session-12-7/tsconfig.json"),
        b"{\r\n\"raw\":\"\xff\"}\n",
    )
    .unwrap();
    std::fs::write(root.join("session-12-7/authored.vue.patina.ts"), b"").unwrap();
    std::fs::write(
        root.join("effective.json"),
        b"{\"extends\":\"./base.json\"}\r\n",
    )
    .unwrap();
    std::fs::write(root.join("provider"), b"not executed").unwrap();
}

#[test]
fn preserves_exact_failure_inputs_before_cleanup_without_claiming_a_child_status() {
    let root = tempfile::tempdir().unwrap();
    fixture(root.path());
    let output = root.path().join("evidence");
    let observed = observation(root.path(), Some(output.clone()));
    observed.completed("prime_virtual_input");
    assert!(
        !output.exists(),
        "successful constructor stages emit no packet"
    );
    observed.failure("spawn_and_open_project", "original failure\n雪");
    std::fs::remove_dir_all(root.path().join("session-12-7")).unwrap();
    let packet: Value =
        serde_json::from_slice(&std::fs::read(output.join("session-12-7.json")).unwrap()).unwrap();
    assert_eq!(
        packet["generatedConfig"]["bytes"],
        serde_json::json!(b"{\r\n\"raw\":\"\xff\"}\n".to_vec())
    );
    assert_eq!(packet["primedVirtualInput"]["bytes"], serde_json::json!([]));
    assert_eq!(
        packet["primedVirtualInput"]["sha256"],
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
    assert_eq!(
        packet["source"]["sha256"],
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    assert_eq!(packet["error"], "original failure\n雪");
    assert_eq!(packet["events"][1]["outcome"], "failed");
    assert!(packet["corsaChildWaitStatus"].is_null());
    assert!(packet["rpcFrameEndpoints"].is_null());
    assert_eq!(packet["nativeQualification"], false);
}

#[test]
fn disabled_or_failed_storage_cannot_replace_the_original_failure() {
    let root = tempfile::tempdir().unwrap();
    fixture(root.path());
    let blocked = root.path().join("blocked");
    std::fs::write(&blocked, "regular file").unwrap();
    for output in [None, Some(blocked)] {
        let observed = observation(root.path(), output);
        let original: Result<(), &str> = Err("original provider failure");
        let returned =
            original.inspect_err(|error| observed.failure("spawn_and_open_project", error));
        assert_eq!(returned, Err("original provider failure"));
    }
    assert!(root.path().join("session-12-7/tsconfig.json").exists());
}

#[derive(Default)]
struct Previous(AtomicUsize);
impl CorsaObserver for Previous {
    fn on_event(&self, _: &CorsaEvent) {
        self.0.fetch_add(1, Ordering::SeqCst);
    }
}
impl ApiProfiler for Previous {
    fn on_profile(&self, _: &ApiProfileEvent) {
        self.0.fetch_add(1, Ordering::SeqCst);
    }
}

#[test]
fn existing_hooks_and_spawn_policy_survive_bounded_diagnostic_collection() {
    let root = tempfile::tempdir().unwrap();
    fixture(root.path());
    let output = root.path().join("evidence");
    let observed = observation(root.path(), Some(output.clone()));
    let previous = Arc::new(Previous::default());
    let config = ApiSpawnConfig::new(root.path().join("provider"))
        .with_mode(ApiMode::AsyncJsonRpcStdio)
        .with_cwd(root.path())
        .with_observer(previous.clone())
        .with_profiler(previous.clone());
    let timeout = config.request_timeout;
    let shutdown = config.shutdown_timeout;
    let config = observed.configure(config);
    assert_eq!(config.request_timeout, timeout);
    assert_eq!(config.shutdown_timeout, shutdown);
    assert_eq!(config.mode, ApiMode::AsyncJsonRpcStdio);
    for _ in 0..130 {
        config
            .observer
            .as_ref()
            .unwrap()
            .on_event(&CorsaEvent::JsonRpcRequestTimedOut {
                method: "updateSnapshot".into(),
                timeout: Duration::from_secs(30),
            });
    }
    config
        .profiler
        .as_ref()
        .unwrap()
        .on_profile(&ApiProfileEvent {
            method: "initialize".into(),
            transport: "jsonrpc".into(),
            phase: ApiProfilePhase::DeserializeResponse,
            duration: Duration::from_nanos(17),
        });
    assert_eq!(previous.0.load(Ordering::SeqCst), 131);
    observed.failure("spawn_and_open_project", "original failure");
    let packet: Value =
        serde_json::from_slice(&std::fs::read(output.join("session-12-7.json")).unwrap()).unwrap();
    assert_eq!(packet["events"].as_array().unwrap().len(), 128);
    assert_eq!(packet["droppedEvents"], 5);
}
