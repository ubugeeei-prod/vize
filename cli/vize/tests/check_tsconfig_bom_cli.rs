//! Whole public config selection and native diagnostics with UTF-8 BOM inputs.
#![expect(clippy::disallowed_types, reason = "whole JSON fixture packets")]
#![expect(clippy::disallowed_methods, reason = "whole JSON fixture packets")]

use crate::support::{corsa_requirement, project_oracle};

use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    process::Command,
};
use vize_shared_lib::cstr;

const INPUT: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/tsconfig-bom-3984/input.json"
));
const EXPECTED: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/tsconfig-bom-3984/expected-cli.json"
));
const STOCK: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/tsconfig-bom-3984/official-whole-observations.json"
));
const MALFORMED: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/tsconfig-bom-3984/malformed-original-whole-controls.json"
));

fn write(root: &Path, name: &str, text: &str) {
    let path = root.join(name);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

fn project(group: &str, corpus: &Value) -> PathBuf {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .join("target/vize-tests/tests")
        .join(cstr!("config-bom-{group}-{}", std::process::id()).as_str());
    assert!(!root.exists());
    for (name, text) in corpus["commonFiles"].as_object().unwrap() {
        write(&root, name, text.as_str().unwrap());
    }
    std::fs::canonicalize(root).unwrap()
}

fn packet(command: &mut Command) -> Value {
    let output = command.output().unwrap();
    json!({"exitCode":output.status.code(),
        "stdout":std::str::from_utf8(&output.stdout).unwrap(),
        "stderr":std::str::from_utf8(&output.stderr).unwrap()})
}

fn expected(root: &Path, phase: &str) -> Value {
    let mut whole: Value = serde_json::from_str(EXPECTED).unwrap();
    // The complete authored DTO binds only the known config-relative alias.
    // The producer's current response never supplies expected fields or paths.
    whole[phase]["programs"][0]["compilerOptions"]["paths"]["@model"][0] =
        json!(root.join("src/model.ts").to_str().unwrap());
    whole[phase].clone()
}

fn check_command(root: &Path, native: &Path, corpus: &Value, explicit: bool) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_vize"));
    command
        .current_dir(root)
        .env("CORSA_PATH", native)
        .args(["check", "--quiet", "--format", "json"]);
    if explicit {
        for path in corpus["authoredSelectedFiles"].as_array().unwrap() {
            command.arg(path.as_str().unwrap());
        }
    }
    command
}

fn plain_output(command: &mut Command) -> &mut Command {
    // Match existing plain-output tests: forced color takes precedence over NO_COLOR.
    command
        .env("NO_COLOR", "1")
        .env_remove("FORCE_COLOR")
        .env_remove("CLICOLOR_FORCE")
}

fn check(root: &Path, native: &Path, corpus: &Value, explicit: bool) -> Value {
    packet(plain_output(&mut check_command(
        root, native, corpus, explicit,
    )))
}

fn capture_malformed(name: &str, actual: &Value) {
    if let Some(capture) = std::env::var_os("VIZE_TSCONFIG_TYPES_CAPTURE") {
        let dir = PathBuf::from(capture).join("utf8-bom");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(name), serde_json::to_vec_pretty(actual).unwrap()).unwrap();
    }
}

fn expected_malformed(root: &Path, group: &str, forced_color: bool) -> Value {
    // #9334 rejects an invalid selected project before input collection. Keep
    // the original packets in MALFORMED; author this successor independently
    // from the current subprocess response, including its complete JSON bytes.
    let malformed_source = if group == "extended" {
        root.join("configs/base.json")
    } else {
        root.join("tsconfig.json")
    };
    let prefix = if forced_color {
        "\x1b[31mError:\x1b[0m"
    } else {
        "Error:"
    };
    json!({
        "exitCode": 2,
        "stdout": "{\n  \"files\": [],\n  \"programs\": [],\n  \"errorCount\": 0,\n  \"warningCount\": 0,\n  \"fileCount\": 0\n}\n",
        "stderr": cstr!(
            "{prefix} Failed to resolve TypeScript configuration `{}`: Configuration error: cannot parse tsconfig {}: JSON parse error: EOF while parsing a value at line 1 column 20\n",
            root.join("tsconfig.json").display(),
            malformed_source.display()
        ),
    })
}

fn run_group(group: &str, variants: &[&str], native: &Path) {
    let corpus: Value = serde_json::from_str(INPUT).unwrap();
    let stock: Value = serde_json::from_str(STOCK).unwrap();
    let exit = project_oracle::diagnostic_exit(native);
    let root = project(group, &corpus);
    let mut calls = 0;
    let mut phases = Vec::new();
    for phase in ["clean", "broken", "repair"] {
        write(
            &root,
            "src/main.ts",
            corpus["phases"][phase].as_str().unwrap(),
        );
        for &variant in variants {
            for (name, text) in corpus["cases"][group][variant].as_object().unwrap() {
                write(&root, name, text.as_str().unwrap());
            }
            let original = packet(Command::new(native).current_dir(&root).args([
                "--project",
                "tsconfig.json",
                "--pretty",
                "false",
            ]));
            assert_eq!(
                original,
                project_oracle::expected(
                    &stock["records"][group][phase][variant]["official"]["typescript-7.0.2"]["check"],
                    phase,
                    exit
                ),
                "stock {group}/{phase}/{variant}"
            );
            let mut actual = Vec::new();
            for explicit in [false, true] {
                let output = check(&root, native, &corpus, explicit);
                assert_eq!(
                    output["exitCode"],
                    json!(i32::from(phase == "broken")),
                    "{output}"
                );
                assert_eq!(output["stderr"], "", "{output}");
                let complete: Value =
                    serde_json::from_str(output["stdout"].as_str().unwrap()).unwrap();
                assert_eq!(
                    complete,
                    expected(&root, phase),
                    "{group}/{phase}/{variant}/explicit={explicit}"
                );
                calls += 1;
                actual.push(json!({"explicit":explicit,"wholePacket":output}));
            }
            phases.push(json!({"phase":phase,"variant":variant,"stock":original,"vize":actual}));
        }
    }
    assert_eq!(calls, variants.len() * 6);
    if let Some(capture) = std::env::var_os("VIZE_TSCONFIG_TYPES_CAPTURE") {
        let dir = PathBuf::from(capture).join("utf8-bom").join(group);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("whole-input.json"), INPUT).unwrap();
        std::fs::write(
            dir.join("runtime.json"),
            serde_json::to_vec_pretty(
                &json!({"nativeBinary":native,"cliBinary":env!("CARGO_BIN_EXE_vize"),
                "projectRoot":root,"phases":phases}),
            )
            .unwrap(),
        )
        .unwrap();
    }
    std::fs::remove_dir_all(root).unwrap();
    eprintln!("complete config BOM {group}: {calls} public native CLI invocations accepted");
}

#[test]
fn bom_root_config_keeps_whole_alias_globals_selection_and_diagnostics() {
    let Some(native) = corsa_requirement::required_or_skip(None::<PathBuf>) else {
        return;
    };
    run_group("direct", &["plain", "bom"], &native);
}

#[test]
fn bom_extended_root_or_parent_keeps_whole_authored_program_and_repair() {
    let Some(native) = corsa_requirement::required_or_skip(None::<PathBuf>) else {
        return;
    };
    run_group("extended", &["plain", "bom-root", "bom-parent"], &native);
}

#[test]
fn malformed_plain_and_bom_configs_report_whole_early_root_admission_failure() {
    let Some(native) = corsa_requirement::required_or_skip(None::<PathBuf>) else {
        return;
    };
    let corpus: Value = serde_json::from_str(INPUT).unwrap();
    let malformed: Value = serde_json::from_str(MALFORMED).unwrap();
    let mut calls = 0;
    let mut actual = Vec::new();
    for (group, variants) in malformed["wholeCases"].as_object().unwrap() {
        let root = project(cstr!("malformed-{group}").as_str(), &corpus);
        for (variant, files) in variants.as_object().unwrap() {
            for (name, text) in files.as_object().unwrap() {
                write(&root, name, text.as_str().unwrap());
            }
            for explicit in [false, true] {
                let output = check(&root, &native, &corpus, explicit);
                calls += 1;
                actual.push(json!({"group":group,"variant":variant,"explicit":explicit,
                    "historicalWholePacket":malformed["wholeOriginalPackets"][group][variant][if explicit { "explicit" } else { "default" }],
                    "historicalPlainExpectation":malformed["expectedPlainFailure"],
                    "wholePacket":output}));
                capture_malformed("malformed-runtime.json", &json!(actual));
                assert_eq!(
                    output,
                    expected_malformed(&root, group, false),
                    "{group}/{variant}/explicit={explicit}"
                );
            }
        }
        std::fs::remove_dir_all(root).unwrap();
    }
    assert_eq!(calls, 8);
    eprintln!("complete config BOM malformed: {calls} public CLI failures accepted");
}

#[test]
fn malformed_whole_packets_obey_controlled_plain_and_forced_color_policies() {
    let Some(native) = corsa_requirement::required_or_skip(None::<PathBuf>) else {
        return;
    };
    let corpus: Value = serde_json::from_str(INPUT).unwrap();
    let malformed: Value = serde_json::from_str(MALFORMED).unwrap();
    // Authored independently from the current response; no escape removal or filtering.
    let historical_colored = json!({"exitCode":1,"stdout":"",
        "stderr":"\x1b[31mError:\x1b[0m JSON parse error: EOF while parsing a value at line 1 column 20\n"});
    let mut actual = Vec::new();
    for (group, variants) in malformed["wholeCases"].as_object().unwrap() {
        let root = project(cstr!("color-{group}").as_str(), &corpus);
        for (variant, files) in variants.as_object().unwrap() {
            for (name, text) in files.as_object().unwrap() {
                write(&root, name, text.as_str().unwrap());
            }
            for explicit in [false, true] {
                for overrides in [
                    &["FORCE_COLOR"][..],
                    &["CLICOLOR_FORCE"],
                    &["FORCE_COLOR", "CLICOLOR_FORCE"],
                ] {
                    let mut command = check_command(&root, &native, &corpus, explicit);
                    plain_output(&mut command);
                    for name in overrides {
                        command.env(name, "1");
                    }
                    let forced = packet(&mut command);
                    actual.push(json!({"group":group,"variant":variant,"explicit":explicit,
                        "forcingVariables":overrides,"noColor":"1",
                        "historicalWholePacket":malformed["wholeOriginalPackets"][group][variant][if explicit { "explicit" } else { "default" }],
                        "historicalForcedExpectation":historical_colored,
                        "historicalControlledExpectation":malformed["expectedPlainFailure"],
                        "forcedWholePacket":forced}));
                    capture_malformed("malformed-color-runtime.json", &json!(actual));
                    assert_eq!(
                        forced,
                        expected_malformed(&root, group, true),
                        "{group}/{variant}/{explicit}/{overrides:?}"
                    );
                    let controlled = packet(plain_output(&mut command));
                    actual.last_mut().unwrap()["controlledWholePacket"] = controlled.clone();
                    capture_malformed("malformed-color-runtime.json", &json!(actual));
                    assert_eq!(
                        controlled,
                        expected_malformed(&root, group, false),
                        "{group}/{variant}/{explicit}/{overrides:?}"
                    );
                }
            }
        }
        std::fs::remove_dir_all(root).unwrap();
    }
    assert_eq!(actual.len(), 24);
    eprintln!(
        "complete config BOM color policy: 24 forced and 24 controlled whole CLI packets accepted"
    );
}
