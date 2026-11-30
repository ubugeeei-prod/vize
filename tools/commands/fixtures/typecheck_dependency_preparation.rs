//! Validate immutable dependency preparation before a divergence comparison.

use regex::Regex;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    fs,
    path::{Path, PathBuf},
};

use vize_tool_support::common;

pub(super) fn read_and_validate_dependency_preparation(
    root: &Path,
    report_dir: &Path,
    project: &Value,
    summary: &Value,
) -> Result<Value, String> {
    // Typecheck targets of one project share its single install.
    let project_id = super::typecheck_source_project_id(project)?;
    let path = report_dir.join(format!("{project_id}-typecheck-dependencies.json"));
    let raw = common::read_text(&path).map_err(|_| {
        format!("Missing typecheck dependency preparation evidence for {project_id}")
    })?;
    let artifact = serde_json::from_str::<Value>(&raw).map_err(|error| {
        format!("Invalid typecheck dependency preparation JSON for {project_id}: {error}")
    })?;
    let performance = project
        .get("typecheckPerformance")
        .ok_or_else(|| format!("{project_id} has no typecheckPerformance"))?;
    let fixture_root = root.join(project_string(project, "fixturePath")?);
    let working_directory = working_directory(&fixture_root, performance)?;
    let nested = working_directory != fixture_root;
    let mut keys = vec![
        "baselinePrepare",
        "evidence",
        "install",
        "lockfile",
        "packageManager",
        "project",
        "qualificationLockfile",
        "revision",
        "schema",
        "version",
    ];
    if nested {
        keys.push("workingDirectory");
    }
    require_exact_keys(
        &artifact,
        &keys,
        &format!("Typecheck dependency preparation keys are invalid for {project_id}"),
    )?;
    if artifact.get("schema").and_then(Value::as_str)
        != Some("vize.fixtureTypecheckDependencyInstall")
        || artifact.get("version").and_then(Value::as_u64) != Some(if nested { 4 } else { 3 })
        || artifact.get("project").and_then(Value::as_str) != Some(project_id.as_str())
        || artifact.get("revision") != project.get("revision")
        || artifact.pointer("/evidence/commitSha") != summary.pointer("/evidence/commitSha")
    {
        return Err(format!(
            "Typecheck dependency preparation identity is invalid for {project_id}"
        ));
    }
    if nested && artifact.get("workingDirectory") != performance.get("workingDirectory") {
        return Err(format!(
            "Typecheck dependency working directory evidence is invalid for {project_id}"
        ));
    }
    if artifact.pointer("/packageManager/name") != performance.get("packageManager")
        || artifact.pointer("/packageManager/version") != performance.get("packageManagerVersion")
    {
        return Err(format!(
            "Typecheck dependency package manager evidence is invalid for {project_id}"
        ));
    }
    let lockfile_path = artifact
        .pointer("/lockfile/path")
        .and_then(Value::as_str)
        .ok_or_else(|| {
            format!("Typecheck dependency lockfile evidence is invalid for {project_id}")
        })?;
    if Some(lockfile_path) != performance.get("lockfile").and_then(Value::as_str) {
        return Err(format!(
            "Typecheck dependency lockfile evidence is invalid for {project_id}"
        ));
    }
    let lockfile = fs::read(working_directory.join(lockfile_path)).map_err(|error| {
        format!("Typecheck dependency lockfile evidence is invalid for {project_id}: {error}")
    })?;
    if artifact
        .pointer("/lockfile/sizeBytes")
        .and_then(Value::as_u64)
        != Some(lockfile.len() as u64)
        || artifact.pointer("/lockfile/sha256").and_then(Value::as_str)
            != Some(sha256_bytes(&lockfile).as_str())
    {
        return Err(format!(
            "Typecheck dependency lockfile evidence is invalid for {project_id}"
        ));
    }
    let qualified_lockfile = qualify_lockfile_bytes(performance, &lockfile)?;
    let qualification = artifact
        .get("qualificationLockfile")
        .unwrap_or(&Value::Null);
    if qualified_lockfile == lockfile {
        if !qualification.is_null() {
            return Err(format!(
                "Unexpected typecheck qualification lockfile for {project_id}"
            ));
        }
    } else {
        require_exact_keys(
            qualification,
            &["mode", "sha256", "sizeBytes"],
            &format!("Typecheck qualification lockfile evidence is invalid for {project_id}"),
        )?;
        if qualification.get("mode").and_then(Value::as_str)
            != Some("pnpm-injected-workspace-packages")
            || qualification.get("sizeBytes").and_then(Value::as_u64)
                != Some(qualified_lockfile.len() as u64)
            || qualification.get("sha256").and_then(Value::as_str)
                != Some(sha256_bytes(&qualified_lockfile).as_str())
        {
            return Err(format!(
                "Typecheck qualification lockfile evidence is invalid for {project_id}"
            ));
        }
    }
    let input_overlays =
        super::typecheck_input_overlays::validate(root, &fixture_root, project, &artifact)?;
    let mut prepared = json!({
        "schema": "vize.fixtureTypecheckPreparationEvidence",
        "version": if nested { 2 } else { 1 },
        "payloadSha256": sha256(raw.as_bytes()),
        "packageManager": artifact["packageManager"],
        "lockfile": artifact["lockfile"],
        "install": {
            "command": artifact.pointer("/install/command").cloned().unwrap_or(Value::Null),
            "exitCode": artifact.pointer("/install/exitCode").cloned().unwrap_or(Value::Null),
            "stdoutSha256": artifact.pointer("/install/stdoutSha256").cloned().unwrap_or(Value::Null),
            "stderrSha256": artifact.pointer("/install/stderrSha256").cloned().unwrap_or(Value::Null),
        },
        "baselinePrepare": artifact.get("baselinePrepare").and_then(|value| {
            if value.is_null() {
                Some(Value::Null)
            } else {
                let mut observed = json!({
                    "command": value.get("command").cloned().unwrap_or(Value::Null),
                    "exitCode": value.get("exitCode").cloned().unwrap_or(Value::Null),
                    "stdoutSha256": value.get("stdoutSha256").cloned().unwrap_or(Value::Null),
                    "stderrSha256": value.get("stderrSha256").cloned().unwrap_or(Value::Null),
                });
                if let Some(inputs) = &input_overlays {
                    observed["inputOverlays"] = json!(inputs);
                }
                Some(observed)
            }
        }).unwrap_or(Value::Null),
    });
    if nested {
        prepared["workingDirectory"] = artifact["workingDirectory"].clone();
    }
    Ok(prepared)
}

pub(super) fn pin_paths(
    project: &Value,
    fixture: &Path,
    config_dir: &Path,
    paths: &mut serde_json::Map<String, Value>,
) -> Result<(), String> {
    let performance = project.get("typecheckPerformance").unwrap_or(&Value::Null);
    super::extend_local_vue_runtime_paths(
        &working_directory(fixture, performance)?,
        config_dir,
        paths,
    )
}

fn working_directory(fixture: &Path, performance: &Value) -> Result<PathBuf, String> {
    let Some(value) = performance.get("workingDirectory") else {
        return Ok(fixture.to_path_buf());
    };
    if value.as_str() == Some(".") {
        return Ok(fixture.to_path_buf());
    }
    let invalid = || {
        "typecheckPerformance.workingDirectory must name a normalized directory inside the fixture"
            .to_string()
    };
    let requested = value.as_str().ok_or_else(invalid)?;
    if requested.contains(['\\', '\0'])
        || requested.as_bytes().get(1) == Some(&b':')
        || requested
            .split('/')
            .any(|part| matches!(part, "" | "." | ".."))
    {
        return Err(invalid());
    }
    let directory = fixture.join(requested);
    if !directory.is_dir()
        || !directory
            .canonicalize()
            .map_err(|_| invalid())?
            .starts_with(fixture.canonicalize().map_err(|_| invalid())?)
    {
        return Err(invalid());
    }
    Ok(directory)
}

fn qualify_lockfile_bytes(performance: &Value, source: &[u8]) -> Result<Vec<u8>, String> {
    if performance.get("packageManager").and_then(Value::as_str) != Some("pnpm")
        || performance.get("workspacePackages").and_then(Value::as_str) != Some("injected")
    {
        return Ok(source.to_vec());
    }
    let source =
        std::str::from_utf8(source).map_err(|_| "pnpm lockfile must be valid UTF-8".to_string())?;
    let settings_pattern = Regex::new(r"(?m)^settings:\r?\n(?:[ \t][^\r\n]*(?:\r?\n|$))*")
        .map_err(|error| error.to_string())?;
    let settings_match = settings_pattern
        .find(source)
        .ok_or_else(|| "pnpm lockfile must contain a top-level settings block".to_string())?;
    let settings = settings_match.as_str();
    let configured_pattern = Regex::new(r"(?m)^[ \t]+injectWorkspacePackages: ([^\r\n]+)\r?$")
        .map_err(|error| error.to_string())?;
    let configured = configured_pattern.find_iter(settings).collect::<Vec<_>>();
    let valid_setting = configured.is_empty()
        || matches!(
            configured[0].as_str().trim_end_matches('\r'),
            "  injectWorkspacePackages: true" | "  injectWorkspacePackages: false"
        );
    if configured.len() > 1 || !valid_setting {
        return Err("pnpm lockfile has an invalid injectWorkspacePackages setting".to_string());
    }
    let qualified_settings = if let Some(setting) = configured.first() {
        if setting.as_str().trim_end_matches('\r') == "  injectWorkspacePackages: false" {
            let false_pattern = Regex::new(r"(?m)^  injectWorkspacePackages: false\r?$")
                .map_err(|error| error.to_string())?;
            false_pattern
                .replace(settings, "  injectWorkspacePackages: true")
                .into_owned()
        } else {
            settings.to_string()
        }
    } else {
        let eol = if settings.contains("\r\n") {
            "\r\n"
        } else {
            "\n"
        };
        format!("{settings}  injectWorkspacePackages: true{eol}")
    };
    let mut qualified = String::with_capacity(
        source.len() + qualified_settings.len().saturating_sub(settings.len()),
    );
    qualified.push_str(&source[..settings_match.start()]);
    qualified.push_str(&qualified_settings);
    qualified.push_str(&source[settings_match.end()..]);
    Ok(qualified.into_bytes())
}

fn project_string(project: &Value, key: &str) -> Result<String, String> {
    project
        .get(key)
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| format!("project {key} must be a string"))
}

fn require_exact_keys(value: &Value, expected: &[&str], message: &str) -> Result<(), String> {
    let object = value.as_object().ok_or_else(|| message.to_string())?;
    let mut actual = object.keys().map(String::as_str).collect::<Vec<_>>();
    actual.sort();
    let mut expected = expected.to_vec();
    expected.sort();
    if actual != expected {
        return Err(message.to_string());
    }
    Ok(())
}

fn sha256(value: &[u8]) -> String {
    format!("{:x}", Sha256::digest(value))
}

fn sha256_bytes(value: &[u8]) -> String {
    sha256(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nested_custody_cannot_replay_a_root_receipt_or_lockfile() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!(
            "vize-nested-custody-{}-{nonce}",
            std::process::id()
        ));
        fs::create_dir_all(root.join("app/frontend")).unwrap();
        let result = (|| -> Result<(), String> {
            let lock = b"nested lockfile\n";
            fs::write(root.join("app/frontend/pnpm-lock.yaml"), lock).unwrap();
            fs::write(
                root.join("app/pnpm-lock.yaml"),
                b"unrelated root lockfile\n",
            )
            .unwrap();
            let project = json!({"id":"fixture", "fixturePath":"app", "revision":"revision",
                "typecheckPerformance":{"workingDirectory":"frontend", "packageManager":"pnpm",
                    "packageManagerVersion":"10.0.0", "lockfile":"pnpm-lock.yaml"}});
            let summary = json!({"evidence":{"commitSha":"commit"}});
            let receipt = json!({"schema":"vize.fixtureTypecheckDependencyInstall", "version":4,
                "workingDirectory":"frontend", "project":"fixture", "revision":"revision",
                "evidence":{"commitSha":"commit"}, "packageManager":{"name":"pnpm", "version":"10.0.0"},
                "lockfile":{"path":"pnpm-lock.yaml", "sizeBytes":lock.len(), "sha256":sha256(lock)},
                "qualificationLockfile":null, "install":{}, "baselinePrepare":null});
            let read = |value: &Value| {
                fs::write(
                    root.join("fixture-typecheck-dependencies.json"),
                    value.to_string(),
                )
                .unwrap();
                read_and_validate_dependency_preparation(&root, &root, &project, &summary)
            };
            let prepared = read(&receipt)?;
            assert_eq!(prepared["version"], 2);
            assert_eq!(prepared["workingDirectory"], "frontend");
            for package_root in ["app/node_modules/vue", "app/frontend/node_modules/vue"] {
                fs::create_dir_all(root.join(package_root)).unwrap();
                fs::write(root.join(package_root).join("package.json"), "{}").unwrap();
            }
            let mut paths = serde_json::Map::new();
            pin_paths(
                &project,
                &root.join("app"),
                &root.join("app/frontend/.vize-baseline"),
                &mut paths,
            )?;
            assert_eq!(paths["vue"], json!(["../node_modules/vue"]));
            let mut changed = receipt.clone();
            changed["workingDirectory"] = json!(".");
            assert!(
                read(&changed)
                    .unwrap_err()
                    .contains("working directory evidence")
            );
            changed = receipt.clone();
            changed["version"] = json!(3);
            changed.as_object_mut().unwrap().remove("workingDirectory");
            assert!(read(&changed).unwrap_err().contains("preparation keys"));
            changed = receipt.clone();
            let root_lock = fs::read(root.join("app/pnpm-lock.yaml")).unwrap();
            changed["lockfile"]["sizeBytes"] = json!(root_lock.len());
            changed["lockfile"]["sha256"] = json!(sha256(&root_lock));
            assert!(read(&changed).unwrap_err().contains("lockfile evidence"));
            for requested in [
                "../app/frontend",
                "frontend/../frontend",
                "C:/frontend",
                "frontend\\src",
                "",
            ] {
                let performance = json!({"workingDirectory": requested});
                assert!(working_directory(&root.join("app"), &performance).is_err());
            }
            Ok(())
        })();
        fs::remove_dir_all(root).unwrap();
        result.unwrap();
    }
}
