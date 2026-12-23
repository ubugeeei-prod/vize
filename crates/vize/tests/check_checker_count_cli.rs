//! #7325: explicit checker width reaches each Corsa CLI process.
#![cfg(unix)]

use std::{fs, os::unix::fs::PermissionsExt, path::Path, process::Command};

fn write_project(root: &Path) -> std::io::Result<()> {
    fs::write(
        root.join("package.json"),
        r#"{"name":"checker-width-test","private":true}"#,
    )?;
    fs::write(
        root.join("tsconfig.json"),
        r#"{"compilerOptions":{"strict":true,"module":"ESNext","moduleResolution":"Bundler"},"include":["*.vue"]}"#,
    )?;
    for name in ["First.vue", "Second.vue"] {
        fs::write(
            root.join(name),
            include_str!("fixtures/import-registration/Child.vue"),
        )?;
    }
    fs::write(
        root.join("corsa.sh"),
        include_str!("programs/report-checker-count.sh"),
    )?;
    fs::set_permissions(root.join("corsa.sh"), fs::Permissions::from_mode(0o755))
}

fn write_independent_projects(root: &Path) -> std::io::Result<()> {
    write_project(root)?;
    fs::write(
        root.join("tsconfig.json"),
        r#"{"files":[],"references":[{"path":"./first"},{"path":"./second"}]}"#,
    )?;
    for name in ["first", "second"] {
        let project = root.join(name);
        fs::create_dir_all(&project)?;
        fs::write(
            project.join("tsconfig.json"),
            r#"{"compilerOptions":{"strict":true,"composite":true,"module":"ESNext","moduleResolution":"Bundler"},"include":["*.vue"]}"#,
        )?;
        fs::write(
            project.join("App.vue"),
            include_str!("fixtures/import-registration/Child.vue"),
        )?;
    }
    Ok(())
}

#[test]
fn cli_checker_count_overrides_environment_for_single_and_sharded_programs() {
    let default_width = std::thread::available_parallelism()
        .map(usize::from)
        .unwrap_or(1)
        .min(8)
        .to_string();
    for (explicit, environment, servers, expected) in [
        (None, None, "1", default_width.as_str()),
        (None, None, "2", "1"),
        (None, Some("6"), "1", "6"),
        (Some("4"), Some("1"), "1", "4"),
        (Some("4"), Some("1"), "2", "4"),
    ] {
        let case = tempfile::tempdir().unwrap();
        let root = case.path();
        write_project(root).unwrap();
        let log = root.join("checkers.log");
        let mut command = Command::new(env!("CARGO_BIN_EXE_vize"));
        command
            .current_dir(root)
            .env_remove("VIZE_CHECKERS")
            .env("VIZE_TEST_CHECKER_LOG", &log)
            .args([
                "check",
                "--no-config",
                "--format",
                "json",
                "--servers",
                servers,
                "--corsa-path",
            ])
            .arg(root.join("corsa.sh"));
        if let Some(value) = environment {
            command.env("VIZE_CHECKERS", value);
        }
        if let Some(value) = explicit {
            command.args(["--checkers", value]);
        }
        let output = command.output().unwrap();
        assert!(output.status.success(), "{output:?}");
        let counts = fs::read_to_string(log).unwrap();
        let expected_counts = vec![expected; if servers == "2" { 2 } else { 1 }];
        assert_eq!(
            counts.lines().collect::<Vec<_>>(),
            expected_counts,
            "each disjoint shard receives the selected worker count"
        );
        let report: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
        assert_eq!(report["errorCount"], 0);
    }
}

#[test]
fn a_large_project_is_one_program_unless_servers_are_requested() {
    let threads = std::thread::available_parallelism().map_or(1, usize::from);
    let case = tempfile::tempdir().unwrap();
    let root = case.path();
    write_project(root).unwrap();
    for index in 0..200 {
        fs::write(
            root.join(format!("Page{index:03}.vue")),
            include_str!("fixtures/import-registration/Child.vue"),
        )
        .unwrap();
    }
    let log = root.join("checkers.log");
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(root)
        .env_remove("VIZE_CHECKERS")
        .env("VIZE_TEST_CHECKER_LOG", &log)
        .args(["check", "--no-config", "--quiet", "--corsa-path"])
        .arg(root.join("corsa.sh"))
        .output()
        .unwrap();
    assert!(output.status.success(), "{output:?}");
    assert_eq!(
        fs::read_to_string(log).unwrap().lines().collect::<Vec<_>>(),
        vec![threads.min(8).to_string()]
    );
}

#[test]
fn invalid_checker_counts_fail_before_starting_corsa() {
    let case = tempfile::tempdir().unwrap();
    let root = case.path();
    write_project(root).unwrap();
    let log = root.join("checkers.log");
    for value in ["0", "-1", "many"] {
        let output = Command::new(env!("CARGO_BIN_EXE_vize"))
            .current_dir(root)
            .env("VIZE_TEST_CHECKER_LOG", &log)
            .args(["check", "--checkers"])
            .arg(value)
            .arg("--corsa-path")
            .arg(root.join("corsa.sh"))
            .output()
            .unwrap();
        assert!(!output.status.success());
        assert!(!log.exists());
    }
}

#[test]
fn independent_programs_share_the_default_machine_checker_budget() {
    let case = tempfile::tempdir().unwrap();
    let root = case.path();
    write_independent_projects(root).unwrap();
    let log = root.join("checkers.log");
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(root)
        .env_remove("VIZE_CHECKERS")
        .env("VIZE_CHECK_SHARE_DECLARATIONS", "0")
        .env("VIZE_TEST_CHECKER_LOG", &log)
        .args([
            "check",
            "--no-config",
            "--quiet",
            "--format",
            "json",
            "--servers",
            "1",
            "--tsconfig",
            "tsconfig.json",
            "--corsa-path",
        ])
        .arg(root.join("corsa.sh"))
        .output()
        .unwrap();
    assert!(output.status.success(), "{output:?}");
    let threads = std::thread::available_parallelism().map_or(1, usize::from);
    let program_concurrency = 2.min((threads / 8).max(1));
    let expected = 8.min((threads / program_concurrency).max(1)).to_string();
    assert_eq!(
        fs::read_to_string(log).unwrap().lines().collect::<Vec<_>>(),
        vec![expected.as_str(), expected.as_str()]
    );
}
