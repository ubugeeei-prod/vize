use super::api_mode_for_executable;
use crate::linter::corsa_session::CorsaTypeAwareSession;
use corsa::api::ApiMode;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use vize_carton::corsa_resolver::platform_suffix;
use vize_shared_lib::cstr;

static NEXT_CASE_ID: AtomicU64 = AtomicU64::new(0);

#[test]
fn uses_json_rpc_for_node_wrappers() {
    assert_eq!(
        api_mode_for_executable(Path::new("/workspace/node_modules/.bin/tsgo")),
        ApiMode::AsyncJsonRpcStdio
    );
    assert_eq!(
        api_mode_for_executable(Path::new(
            "/workspace/node_modules/@typescript/native-preview/bin/tsgo.js"
        )),
        ApiMode::AsyncJsonRpcStdio
    );
}

#[test]
fn uses_json_rpc_for_typescript_native_preview_binaries() {
    assert_eq!(
        api_mode_for_executable(Path::new(
            "/workspace/node_modules/@typescript/native-preview-darwin-arm64/lib/tsgo"
        )),
        ApiMode::AsyncJsonRpcStdio
    );
}

#[test]
fn uses_json_rpc_for_typescript_seven_native_binaries() {
    let suffix = platform_suffix();
    for executable in ["tsc", "tsc.exe"] {
        let path = PathBuf::from(format!(
            "/workspace/node_modules/@typescript/typescript-{suffix}/lib/{executable}"
        ));

        assert_eq!(
            api_mode_for_executable(&path),
            ApiMode::AsyncJsonRpcStdio,
            "{}",
            path.display()
        );
    }
}

#[test]
fn uses_msgpack_for_generic_native_binaries() {
    assert_eq!(
        api_mode_for_executable(Path::new("/workspace/bin/corsa")),
        ApiMode::SyncMsgpackStdio
    );
}

#[test]
fn cleans_session_root_when_spawn_fails() {
    let root = case_dir("spawn-fails");
    let _ = std::fs::remove_dir_all(&root);
    let source = root.join("Component.vue");
    let invalid_corsa = root.join("not-corsa");

    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("package.json"), "{}").unwrap();
    std::fs::write(&invalid_corsa, "").unwrap();

    let error = match CorsaTypeAwareSession::new_with_corsa_path(
        source.to_str().unwrap(),
        Some(invalid_corsa.as_path()),
        None,
    ) {
        Ok(mut session) => {
            session.close();
            panic!("invalid corsa executable unexpectedly started");
        }
        Err(error) => error,
    };

    assert!(error.contains("Failed to start corsa type-aware session"));
    assert!(!root.join(".vize").join("patina").exists());

    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn starts_type_aware_session_from_package_root() {
    let Some(corsa_path) = retained_document_corsa_path() else {
        return;
    };
    let root = case_dir("package-root");
    let _ = std::fs::remove_dir_all(&root);
    let source = root.join("src").join("Component.vue");

    std::fs::create_dir_all(source.parent().unwrap()).unwrap();
    std::fs::write(root.join("package.json"), "{}").unwrap();
    std::fs::write(&source, "<template />").unwrap();

    let mut session = match CorsaTypeAwareSession::new_with_corsa_path(
        source.to_str().unwrap(),
        Some(&corsa_path),
        None,
    ) {
        Ok(session) => session,
        Err(error) if is_standard_tsgo_project_session_gap(&corsa_path, &error) => {
            let _ = std::fs::remove_dir_all(&root);
            return;
        }
        Err(error) => panic!("package-root patina session should start: {error:?}"),
    };
    session
        .open_virtual_project("const value: number = 1;\n", source.to_str().unwrap())
        .expect("package-root patina session should refresh the virtual file");
    let deleted_paths = session.refresh_counts().deleted;
    assert_eq!(deleted_paths, 0);
    session.close();

    let _ = std::fs::remove_dir_all(&root);
}

fn case_dir(name: &str) -> std::path::PathBuf {
    let id = NEXT_CASE_ID.fetch_add(1, Ordering::Relaxed);
    crate::linter::tests::scratch_project_root().join(&*cstr!(
        "patina-corsa-session-{name}-{}-{id}",
        std::process::id()
    ))
}

#[test]
fn open_session_projects_are_outside_the_authored_vue_corpus() {
    let corpus = || {
        let mut paths = Vec::new();
        davinci_test_support::corpus::collect_vue_files(
            Path::new(env!("CARGO_MANIFEST_DIR")),
            &mut paths,
        );
        paths
    };
    let before = corpus();
    let case = case_dir("corpus-isolation");
    let parent = case.parent().unwrap();
    std::fs::create_dir_all(parent).unwrap();
    let project = tempfile::Builder::new()
        .prefix(case.file_name().unwrap())
        .tempdir_in(parent)
        .unwrap();
    let transient = project.path().join("Child.vue");
    std::fs::write(&transient, "<template><p/></template>").unwrap();

    assert_eq!(corpus(), before, "open test project {transient:?}");
}

fn repo_root() -> &'static Path {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(2)
        .expect("the crate is two levels below the repository root")
}

pub(in crate::linter::corsa_session) fn test_corsa_path() -> Option<PathBuf> {
    let repo_root = repo_root();
    let stable = repo_root
        .join("node_modules")
        .join("@typescript")
        .join(&*cstr!("typescript-{}", platform_suffix()))
        .join("lib")
        .join(&*cstr!("tsc{}", std::env::consts::EXE_SUFFIX));
    if stable.is_file() {
        return Some(stable);
    }

    let native = repo_root
        .join("node_modules")
        .join("@typescript")
        .join(&*cstr!("native-preview-{}", platform_suffix()))
        .join("lib")
        .join(&*cstr!("tsgo{}", std::env::consts::EXE_SUFFIX));
    if native.is_file() {
        return Some(native);
    }

    let wrapper = repo_root.join("node_modules").join(".bin").join("tsgo");
    if wrapper.is_file() {
        Some(wrapper)
    } else {
        None
    }
}

fn is_standard_tsgo_project_session_gap(corsa_path: &Path, error: &str) -> bool {
    is_typescript_runtime(corsa_path)
        && (error.contains("project session did not resolve a project")
            || error.contains("no project found for file"))
}

fn is_typescript_runtime(corsa_path: &Path) -> bool {
    let mut after_typescript_scope = false;
    for component in corsa_path.components() {
        let text = component.as_os_str().to_string_lossy();
        if after_typescript_scope
            && (text.starts_with("typescript-")
                || text == "native-preview"
                || text.starts_with("native-preview-"))
        {
            return true;
        }
        after_typescript_scope = text == "@typescript";
    }
    is_typescript_bin_wrapper(corsa_path)
}

fn is_typescript_bin_wrapper(corsa_path: &Path) -> bool {
    if corsa_path
        .parent()
        .and_then(Path::file_name)
        .and_then(|name| name.to_str())
        != Some(".bin")
    {
        return false;
    }

    let Some(name) = corsa_path.file_name().and_then(|name| name.to_str()) else {
        return false;
    };
    if name != "tsc" && name != "tsgo" {
        return false;
    }

    std::fs::read_to_string(corsa_path).is_ok_and(|contents| {
        contents.contains("@typescript/typescript-")
            || contents.contains("@typescript/native-preview")
    })
}

#[test]
fn standard_tsgo_project_session_gap_is_limited_to_typescript_runtimes() {
    let ts7 = Path::new("/workspace/node_modules/@typescript/typescript-darwin-arm64/lib/tsc");
    let native_preview =
        Path::new("/workspace/node_modules/@typescript/native-preview-darwin-arm64/lib/tsgo");
    let message = "Failed to start corsa type-aware session: protocol error: project session did not resolve a project";

    assert!(is_standard_tsgo_project_session_gap(ts7, message));
    assert!(is_standard_tsgo_project_session_gap(
        native_preview,
        message
    ));
    assert!(!is_standard_tsgo_project_session_gap(
        Path::new("/workspace/bin/corsa"),
        message
    ));
}

#[test]
fn standard_tsgo_project_session_gap_accepts_pnpm_bin_wrappers() {
    let root = case_dir("tsgo-wrapper");
    let bin_dir = root.join("node_modules").join(".bin");
    let wrapper = bin_dir.join("tsgo");
    std::fs::create_dir_all(&bin_dir).unwrap();
    std::fs::write(
        &wrapper,
        "exec node \"$basedir/../@typescript/native-preview/bin/tsgo.js\" \"$@\"\n",
    )
    .unwrap();

    assert!(is_standard_tsgo_project_session_gap(
        &wrapper,
        "api: client error: no project found for file active.patina.ts"
    ));

    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn revisiting_rewritten_source_restores_its_probe_coordinates() {
    let Some(corsa_path) = retained_document_corsa_path() else {
        return;
    };
    let root = case_dir("revisit-rewritten-😀");
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join("package.json"), "{}").unwrap();
    std::fs::write(root.join("Child.vue"), "<script setup lang=\"ts\">defineProps<{ label: string }>()</script><template><span /></template>").unwrap();
    let filename = root.join("Parent.vue");
    let filename = filename.to_str().unwrap();
    let mut session = CorsaTypeAwareSession::new_with_corsa_path(filename, Some(&corsa_path), None)
        .expect("start real checker");
    let source = "import Child from './Child.vue';\nconst pending: Promise<number> = Promise.resolve(42);\npending;\n";
    let at = source.rfind("pending;").unwrap() as u32;
    session.open_virtual_project(source, filename).unwrap();
    assert!(
        session
            .document_query(filename)
            .unwrap()
            .document
            .rewritten_source
            .is_some(),
        "fixture must rewrite a real Vue dependency"
    );
    let before = session
        .document_query(filename)
        .unwrap()
        .probe_types_at_offsets(source, &[(at, false, false)])
        .unwrap();
    assert_eq!(before.len(), 1);
    assert!(
        before
            .first()
            .and_then(Option::as_ref)
            .is_some_and(|probe| probe
                .type_texts
                .iter()
                .any(|text| text == "Promise<number>")),
        "first query must observe the promise: {before:?}"
    );
    let second = root.join("Other.ts");
    let other = "// unrelated 😀\nconst answer: string = 'other';\nanswer;\n";
    let second = second.to_str().unwrap();
    session.open_virtual_project(other, second).unwrap();
    assert!(
        session
            .document_query(second)
            .unwrap()
            .document
            .rewritten_source
            .is_none()
    );
    session.open_virtual_project(source, filename).unwrap();
    let revisited = session
        .document_query(filename)
        .unwrap()
        .probe_types_at_offsets(source, &[(at, false, false)])
        .unwrap();
    assert_eq!(
        revisited, before,
        "revisiting unchanged A after B must preserve all type facts"
    );
    session.close();
    std::fs::remove_dir_all(root).unwrap();
}

mod batch;
mod component_isolation;
mod deprecation_requests;
mod enum_requests;
mod retained_documents;
mod shared_answers;

fn retained_document_corsa_path() -> Option<PathBuf> {
    let required = std::env::var("VIZE_TEST_REQUIRE_TSGO").as_deref() == Ok("1");
    if !required && std::env::var("VIZE_TEST_DISABLE_TSGO").as_deref() == Ok("1") {
        return None;
    }
    let path = std::env::var_os("VIZE_TEST_TSGO_PATH")
        // The session would resolve a relative path against the test's own project.
        .map(|path| repo_root().join(path))
        .or_else(test_corsa_path);
    assert!(
        !required || path.is_some(),
        "retained-document regressions require the real checker runtime"
    );
    path
}
