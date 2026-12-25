//! Static option selection keeps authored HTML ownership on both SSR lanes.
#![expect(
    clippy::disallowed_macros,
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::expect_used,
    reason = "complete public compiler packets and independent pinned Vue runtime evidence"
)]

use serde_json::{Value, json};
use std::{
    fs::File,
    path::Path,
    process::Command,
    time::{Duration, Instant},
};
use vize_compiler_ssr::differential::on_both_lanes;
use vize_compiler_ssr::{
    Allocator, CompilerError, SsrCodegenResult, SsrCompilerOptions, compile_ssr_with_options,
};

const ORIGINAL: &str = include_str!(
    "../../../../../tests/_fixtures/differential/compiler/ssr-static-selected/original-cases.json"
);
const ADDITIONAL: &str = include_str!(
    "../../../../../tests/_fixtures/differential/compiler/ssr-static-selected/additional-cases.json"
);
const BASELINE: &str = include_str!(
    "../../../../../tests/_fixtures/differential/compiler/ssr-static-selected/original-public-packets.jsonl"
);

fn observe(source: &str) -> Value {
    let allocator = Allocator::new();
    let (_, diagnostics, result) =
        compile_ssr_with_options(&allocator, source, SsrCompilerOptions::default());
    let SsrCodegenResult {
        code,
        preamble,
        map,
    } = result;
    let diagnostics: Vec<_> = diagnostics
        .into_iter()
        .map(|error| {
            let CompilerError { code, message, loc } = error;
            json!({ "code": code as u16, "message": message, "loc": loc })
        })
        .collect();
    json!({ "code": code, "preamble": preamble, "map": map, "diagnostics": diagnostics })
}

#[test]
fn authored_selected_keeps_complete_two_lane_packets_and_pinned_vue_html() {
    let original: Vec<Value> = serde_json::from_str(ORIGINAL).expect("original 14 inputs");
    let additional: Vec<Value> =
        serde_json::from_str(ADDITIONAL).expect("eight separate new inputs");
    assert_eq!([original.len(), additional.len()], [14, 8]);
    let baseline: Vec<Value> = BASELINE
        .lines()
        .map(|line| serde_json::from_str(line).expect("immutable actual Ubuntu public packet"))
        .collect();
    assert_eq!(baseline.len(), original.len());
    let controls = [
        "dynamic-selected",
        "long-dynamic-selected",
        "outside-select",
        "model-without-selected",
        "without-value",
    ];
    let mut rows = Vec::new();
    for (index, case) in original.iter().chain(&additional).enumerate() {
        let id = case["id"].as_str().expect("case id");
        let source = case["source"].as_str().expect("complete source");
        let (selected, lane, legacy) = on_both_lanes(|| observe(source));
        let (repeated, repeated_lane, repeated_legacy) = on_both_lanes(|| observe(source));
        // Retain complete results before semantic, parity or repeat assertions.
        let row = json!({ "id": id, "source": source, "lane": lane,
            "selected": selected, "legacy": legacy, "repeated": repeated,
            "repeatedLane": repeated_lane, "repeatedLegacy": repeated_legacy });
        println!("SSR_STATIC_SELECTED_PACKET={row}");
        assert_eq!(lane, ["s4"], "{id}: actual production emitter");
        assert_eq!(repeated_lane, lane, "{id}: repeated lane verdict");
        assert_eq!(selected, legacy, "{id}: every public field");
        assert_eq!(repeated, selected, "{id}: complete selected repeat");
        assert_eq!(repeated_legacy, legacy, "{id}: complete legacy repeat");
        assert_eq!(selected["diagnostics"], json!([]), "{id}: diagnostics");
        assert_eq!(
            selected["map"],
            Value::Null,
            "{id}: default map disposition"
        );
        if index < baseline.len() {
            assert_eq!(baseline[index]["id"], case["id"]);
            assert_eq!(baseline[index]["source"], case["source"]);
            if controls.iter().any(|control| *control == id) {
                assert_eq!(
                    selected, baseline[index]["selected"],
                    "{id}: unchanged control packet"
                );
                assert_eq!(
                    legacy, baseline[index]["legacy"],
                    "{id}: unchanged legacy control packet"
                );
            }
        }
        rows.push(row);
    }
    let profile = if std::env::var("NEXTEST_PROFILE").as_deref() == Ok("full") {
        "full"
    } else {
        "pr"
    };
    let directory = Path::new(env!("CARGO_MANIFEST_DIR")).join(format!(
        "../../target/nextest/{profile}/ssr-static-selected/{}",
        std::process::id()
    ));
    for mode in ["development", "production"] {
        let directory = directory.join(mode);
        std::fs::create_dir_all(&directory).expect("durable evidence directory");
        let input = directory.join("input.json");
        std::fs::write(
            &input,
            serde_json::to_vec(&rows).expect("complete runtime input"),
        )
        .expect("retain input before child launch");
        let stdout_path = directory.join("stdout.bin");
        let stderr_path = directory.join("stderr.bin");
        let stdout = File::create(&stdout_path).expect("durable stdout");
        let stderr = File::create(&stderr_path).expect("durable stderr");
        let started = Instant::now();
        let mut child = Command::new("node")
            .arg(
                Path::new(env!("CARGO_MANIFEST_DIR"))
                    .join("../../../tests/tooling/support/ssr-static-selected.ts"),
            )
            .arg(&input)
            .arg(mode)
            .env("NODE_ENV", mode)
            .stdout(stdout)
            .stderr(stderr)
            .spawn()
            .expect("genuine pinned Vue runtime process");
        let mut timed_out = false;
        let status = loop {
            if let Some(status) = child.try_wait().expect("runtime process status") {
                break status;
            }
            if started.elapsed() >= Duration::from_secs(55) {
                timed_out = true;
                child.kill().expect("stop timed-out child");
                break child.wait().expect("reap timed-out child");
            }
            std::thread::sleep(Duration::from_millis(10));
        };
        let stdout = std::fs::read(&stdout_path).expect("complete stdout");
        let stderr = std::fs::read(&stderr_path).expect("complete stderr");
        let receipt = json!({ "mode": mode, "pid": child.id(), "status": status.to_string(),
            "code": status.code(), "timedOut": timed_out, "elapsedMs": started.elapsed().as_millis(),
            "stdout": String::from_utf8_lossy(&stdout), "stderr": String::from_utf8_lossy(&stderr) });
        std::fs::write(
            directory.join("receipt.json"),
            serde_json::to_vec(&receipt).expect("receipt"),
        )
        .expect("retain outcome before assertions");
        println!("SSR_STATIC_SELECTED_RUNTIME={receipt}");
        assert!(!timed_out, "runtime deadline: {receipt}");
        assert!(status.success(), "runtime failed: {receipt}");
        assert_eq!(stderr, Vec::<u8>::new(), "runtime stderr");
        let result: Value = serde_json::from_slice(&stdout).expect("complete runtime JSON");
        assert_eq!(result["mode"], mode);
        assert_eq!(result["stage"], "complete");
        assert_eq!(result["errors"], json!([]));
        assert_eq!(result["comparisons"], 300);
    }
}
