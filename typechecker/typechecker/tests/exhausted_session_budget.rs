//! A project session answers every file from one TypeScript checker, whose
//! relation cache caps the budget of each new comparison. Once that cache
//! fills, the session reports TS2859 and false errors that a CLI run, which
//! spreads the files over its checkers, does not. Every session route must
//! report the clean CLI run's diagnostics or fail; none may report its own.
#![cfg(unix)]
#![expect(
    clippy::disallowed_macros,
    clippy::disallowed_types,
    clippy::disallowed_methods,
    reason = "whole native fixture packets use std strings"
)]

use std::{
    fs,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
};
use vize_typechecker::{BatchTypeChecker, BatchTypeCheckerOptions, BatchTypeCheckerTrait};

const CORPUS: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/exhausted-session-budget/"
);
const CONFIG: &str = r#"{"compilerOptions":{"strict":true,"noEmit":true,"skipLibCheck":true,"target":"ES2022","module":"ESNext","moduleResolution":"bundler","types":[]},"include":["*.ts"]}"#;

/// Comparisons per heavy file. Relating the source union to the rotated
/// target union fails about `ARMS² / 2` times: just under the budget of a
/// fresh checker, far over it once another heavy file filled the cache.
const ARMS: usize = 1950;

fn native() -> Option<PathBuf> {
    let required = std::env::var("VIZE_TEST_REQUIRE_TSGO").as_deref() == Ok("1");
    if std::env::var_os("VIZE_TEST_DISABLE_TSGO").is_some() {
        assert!(!required, "required native budget laws cannot be disabled");
        return None;
    }
    Some(
        vize_carton::corsa_resolver::resolve_corsa_executable(
            vize_carton::corsa_resolver::CorsaResolveRequest {
                explicit_path: std::env::var_os("CORSA_PATH").as_deref().map(Path::new),
                project_root: Some(Path::new(env!("CARGO_MANIFEST_DIR"))),
            },
        )
        .expect("actual native runtime is required")
        .canonicalize()
        .unwrap(),
    )
}

/// One heavy file: the template's assignment needs every arm of `S` to find
/// its match half way round `T`, and the planted error stays a real one.
fn heavy(name: &str) -> String {
    let template = fs::read_to_string(format!("{CORPUS}heavy.ts.txt")).unwrap();
    let arms = |parameter: &str, offset: usize| {
        (0..ARMS)
            .map(|arm| {
                format!(
                    "(({parameter}: \"{name}{}\") => void)",
                    (arm + offset) % ARMS
                )
            })
            .collect::<Vec<_>>()
            .join(" | ")
    };
    template
        .replace("SOURCE_ARMS", &arms("x", 0))
        .replace("TARGET_ARMS", &arms("y", ARMS / 2))
}

fn project(broken: bool) -> tempfile::TempDir {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    fs::write(root.join("tsconfig.json"), CONFIG).unwrap();
    fs::write(root.join("first.ts"), heavy("first")).unwrap();
    fs::write(root.join("second.ts"), heavy("second")).unwrap();
    if broken {
        fs::write(
            root.join("broken.ts"),
            fs::read(format!("{CORPUS}broken.ts.txt")).unwrap(),
        )
        .unwrap();
    }
    temp
}

fn checker(root: &Path, native: &Path) -> BatchTypeChecker {
    let mut checker = BatchTypeChecker::with_options_and_corsa_path(
        root,
        BatchTypeCheckerOptions::default(),
        Some(native),
    )
    .unwrap();
    // Enough checkers that each heavy file gets one of its own. With two,
    // TypeScript 7.1.2 puts both files on one checker, and plain `tsc` then
    // reports TS2859 as well.
    checker.set_server_count(Some(1));
    checker.set_checker_count(Some(4));
    checker.scan_project().unwrap();
    checker
}

/// A Corsa whose CLI dies by signal, so the run degrades to the session.
fn degraded(root: &Path, native: &Path) -> PathBuf {
    let program = root.join("degraded-corsa.cjs");
    let source = fs::read_to_string(format!("{CORPUS}degraded-corsa.cjs.txt"))
        .unwrap()
        .replace("NATIVE_RUNTIME", &serde_json::to_string(native).unwrap());
    fs::write(&program, source).unwrap();
    fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
    program
}

fn rows(
    root: &Path,
    result: &vize_typechecker::BatchTypeCheckResult,
) -> Vec<(String, u32, Option<u32>)> {
    let root = root.canonicalize().unwrap();
    let mut rows: Vec<_> = result
        .diagnostics
        .iter()
        .map(|d| {
            (
                d.file
                    .strip_prefix(&root)
                    .unwrap()
                    .to_string_lossy()
                    .into_owned(),
                d.line,
                d.code,
            )
        })
        .collect();
    rows.sort();
    rows
}

fn clean_rows() -> Vec<(String, u32, Option<u32>)> {
    vec![
        ("first.ts".into(), 5, Some(2322)),
        ("second.ts".into(), 5, Some(2322)),
    ]
}

const REFUSAL: &str = "Same-config native diagnostic completion failed: corsa error (exit code 1): the project session gave up comparing types (1 TS2859 diagnostics), so its result is incomplete and was discarded";

fn refusal(error: &vize_typechecker::CorsaError) -> Option<String> {
    error.to_string().lines().last().map(str::to_owned)
}

#[test]
fn every_session_route_reports_the_clean_cli_result_or_fails() {
    let Some(native) = native() else { return };

    // The clean CLI run gives the two heavy files different checkers.
    let temp = project(false);
    let root = temp.path();
    let clean = checker(root, &native).check_project().unwrap();
    assert_eq!(rows(root, &clean), clean_rows());

    // A retained session's checker runs out of budget on the second file; the
    // persistent route re-checks through the CLI and reports its result.
    let mut persistent = checker(root, &native);
    let rechecked = persistent.check_persistent_project().unwrap();
    assert_eq!(rows(root, &rechecked), clean_rows());
    let metrics = persistent.incremental_metrics();
    assert_eq!(
        (
            metrics.session_to_cli_fallbacks,
            metrics.last_session_to_cli_fallback
        ),
        (1, true)
    );

    // The CLI dies, so no faithful result exists: the run fails.
    let degraded_native = degraded(root, &native);
    let error = checker(root, &degraded_native).check_project().unwrap_err();
    assert_eq!(refusal(&error).as_deref(), Some(REFUSAL), "{error}");

    // A syntax error stops the CLI before its semantic pass, so the session
    // answers; its exhausted result fails the run too.
    let temp = project(true);
    let root = temp.path();
    let error = checker(root, &native).check_project().unwrap_err();
    assert_eq!(refusal(&error).as_deref(), Some(REFUSAL), "{error}");
    assert_eq!(
        error.to_string().lines().nth(1),
        Some("broken.ts(1,15): error TS1109: Expression expected."),
        "{error}"
    );
}
