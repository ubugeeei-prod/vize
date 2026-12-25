use super::{
    CorsaResolveRequest, Path, PathBuf, SESSION_DIRECTORY_PREFIX, String, TSCONFIG_CONTENTS,
    ToCompactString, Value, cstr, remove_session_root,
};
use vize_shared_lib::profile;
use vize_typechecker::{TsconfigOwnershipCache, TsconfigSourceKind};

mod files;
mod walk;

use files::ambient_program_files;

pub(super) fn session_store_root(project_root: &Path) -> PathBuf {
    project_root.join(".vize").join("patina")
}

fn legacy_session_store_root(project_root: &Path) -> PathBuf {
    project_root
        .join("node_modules")
        .join(".vize")
        .join("patina")
}

pub(super) fn cleanup_stale_session_roots(project_root: &Path) {
    cleanup_stale_sessions_in(&session_store_root(project_root));
    cleanup_stale_sessions_in(&legacy_session_store_root(project_root));
}

fn cleanup_stale_sessions_in(session_store: &Path) {
    let Ok(entries) = std::fs::read_dir(session_store) else {
        return;
    };

    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_dir() {
            continue;
        }

        let name = entry.file_name();
        let Some(name) = name.to_str() else {
            continue;
        };
        if is_stale_session_directory(name) {
            remove_session_root(&entry.path());
        }
    }
}

pub(super) fn is_stale_session_directory(name: &str) -> bool {
    let Some(pid) = session_directory_pid(name) else {
        return false;
    };
    !process_is_running(pid)
}

fn session_directory_pid(name: &str) -> Option<u64> {
    let rest = name.strip_prefix(SESSION_DIRECTORY_PREFIX)?;
    let (pid, _) = rest.split_once('-')?;
    pid.parse().ok()
}

#[cfg(unix)]
fn process_is_running(pid: u64) -> bool {
    if pid == 0 || pid > i32::MAX as u64 {
        return false;
    }

    // `kill(pid, 0)` sends nothing and only checks that the process exists.
    // `EPERM` means it exists but belongs to another user.
    let Some(pid) = rustix::process::Pid::from_raw(pid as i32) else {
        return false;
    };
    match rustix::process::test_kill_process(pid) {
        Ok(()) => true,
        Err(error) => error == rustix::io::Errno::PERM,
    }
}

#[cfg(not(unix))]
fn process_is_running(_pid: u64) -> bool {
    true
}

pub(super) fn remove_empty_session_parents(session_root: &Path) {
    let Some(session_store) = session_root.parent() else {
        return;
    };
    let _ = std::fs::remove_dir(session_store);

    let Some(vize_dir) = session_store.parent() else {
        return;
    };
    if vize_dir.file_name().and_then(|name| name.to_str()) == Some(".vize") {
        let _ = std::fs::remove_dir(vize_dir);
    }
}

pub(in crate::linter) fn resolve_project_root(filename: &str) -> PathBuf {
    let start_dir = source_directory(filename);
    let mut current = start_dir.as_path();
    let mut vue_root = None;

    loop {
        if current.join("package.json").is_file() {
            return current.to_path_buf();
        }
        if vue_root.is_none() && current.join("node_modules").join("vue").is_dir() {
            vue_root = Some(current.to_path_buf());
        }
        let Some(parent) = current.parent() else {
            break;
        };
        current = parent;
    }

    vue_root.unwrap_or(start_dir)
}

pub(in super::super) fn runtime_project_root<'a>(
    project_root: &'a Path,
    tsconfig: Option<&'a Path>,
) -> &'a Path {
    tsconfig
        .and_then(Path::parent)
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or(project_root)
}

pub(in super::super) fn resolve_corsa_executable(
    project_root: &Path,
    runtime_root: &Path,
    configured_path: Option<&Path>,
) -> Result<PathBuf, String> {
    // A relative configured runtime belongs to the authored project; only
    // discovery starts from the selected tsconfig directory.
    let configured = configured_path.map(|path| project_root.join(path));
    let request = CorsaResolveRequest {
        explicit_path: configured.as_deref(),
        project_root: Some(runtime_root),
    };

    vize_carton::corsa_resolver::resolve_corsa_executable(request).map_err(|error| cstr!("{error}"))
}

fn source_directory(filename: &str) -> PathBuf {
    let path = Path::new(filename);
    if path.is_absolute() {
        return path
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| path.to_path_buf());
    }

    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let joined = cwd.join(path);
    joined.parent().map(Path::to_path_buf).unwrap_or(cwd)
}

pub(in super::super) fn remove_finished_process_sessions(project_root: &Path) {
    let pid = u64::from(std::process::id());
    remove_pid_sessions(&session_store_root(project_root), pid);
    remove_pid_sessions(&legacy_session_store_root(project_root), pid);
}

fn remove_pid_sessions(session_store: &Path, pid: u64) {
    let Ok(entries) = std::fs::read_dir(session_store) else {
        return;
    };
    let prefix = cstr!("session-{pid}-");
    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_dir() {
            continue;
        }
        let name = entry.file_name();
        let Some(name) = name.to_str() else {
            continue;
        };
        if name.starts_with(prefix.as_str()) {
            remove_session_root(&entry.path());
        }
    }
}

pub(in super::super) fn session_tsconfig_contents(
    project_root: &Path,
    tsconfig: Option<&Path>,
) -> String {
    let mut value = stub_tsconfig_value();
    if let Some(tsconfig) = tsconfig {
        overlay_user_compiler_options(&mut value, project_root, tsconfig);
        let declarations = profile!(
            "patina.corsa_session.ambient_program_files",
            ambient_program_files(project_root, tsconfig)
        );
        if !declarations.is_empty() {
            insert_files(&mut value, &declarations);
        }
    }
    match serde_json::to_string_pretty(&value) {
        Ok(text) => {
            let mut rendered = text.to_compact_string();
            rendered.push('\n');
            rendered
        }
        Err(_) => TSCONFIG_CONTENTS.to_compact_string(),
    }
}

pub(in crate::linter) fn effective_tsconfig_for_source(
    filename: &str,
    configured_tsconfig: Option<&Path>,
    ownership: &mut TsconfigOwnershipCache,
) -> Option<PathBuf> {
    let shell = configured_tsconfig
        .map(absolute_path)
        .or_else(|| nearest_tsconfig(filename))?;
    let source = absolute_path(Path::new(filename));
    let source_kind = match source.extension().and_then(|extension| extension.to_str()) {
        Some("js" | "jsx" | "mjs" | "cjs") => TsconfigSourceKind::JavaScript,
        _ => TsconfigSourceKind::Typed,
    };
    Some(ownership.effective_config_for_source(&shell, &source, source_kind))
}

fn absolute_path(path: &Path) -> PathBuf {
    if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir().map_or_else(|_| path.to_path_buf(), |cwd| cwd.join(path))
    }
}

fn stub_tsconfig_value() -> Value {
    serde_json::json!({
        "compilerOptions": {
            "target": "ES2022",
            "module": "ESNext",
            "moduleResolution": "bundler",
            "allowImportingTsExtensions": true,
            "lib": ["ES2022", "DOM", "DOM.Iterable"],
            "rootDirs": [".", "../../.."],
            "strict": true,
            "noEmit": true,
            "skipLibCheck": true
        },
        "include": ["**/*.patina.ts"]
    })
}

pub(in crate::linter) fn nearest_tsconfig(filename: &str) -> Option<PathBuf> {
    let mut current = source_directory(filename);
    loop {
        let candidate = current.join("tsconfig.json");
        if candidate.is_file() {
            return Some(candidate);
        }
        if !current.pop() {
            return None;
        }
    }
}

pub(in crate::linter) fn validate_tsconfig(
    project_root: &Path,
    tsconfig: &Path,
) -> Result<(), String> {
    let mut project = vize_typechecker::VirtualProject::new(project_root).map_err(|error| {
        cstr!(
            "Cannot load type-aware project configuration {}: {error}",
            tsconfig.display()
        )
    })?;
    project.set_tsconfig_path(Some(tsconfig.to_path_buf()));
    project.checked_config_chain_paths().map_err(|error| {
        cstr!(
            "Cannot load type-aware project configuration {}: {error}",
            tsconfig.display()
        )
    })?;

    let unresolved = project.unresolved_tsconfig_extends();
    if unresolved.is_empty() {
        return Ok(());
    }

    let mut message = cstr!(
        "Cannot load type-aware project configuration {}:",
        tsconfig.display()
    );
    for entry in unresolved {
        message.push_str("\n- ");
        message.push_str(entry.message().as_str());
    }
    Err(message)
}

fn overlay_user_compiler_options(value: &mut Value, project_root: &Path, tsconfig: &Path) {
    let Ok(snapshot) = vize_typechecker::snapshot_tsconfig_compiler_options(project_root, tsconfig)
    else {
        return;
    };
    let Some(options) = value
        .get_mut("compilerOptions")
        .and_then(Value::as_object_mut)
    else {
        return;
    };
    for key in [
        "paths",
        "baseUrl",
        "types",
        "typeRoots",
        "noUncheckedIndexedAccess",
        "lib",
    ] {
        if let Some(option) = snapshot.get(key) {
            options.insert(json_string(key), option.clone());
        }
    }
}

fn insert_files(value: &mut Value, declarations: &[String]) {
    let Some(root) = value.as_object_mut() else {
        return;
    };
    let files = declarations
        .iter()
        .map(|path| Value::String(json_string(path.as_str())))
        .collect();
    root.insert(json_string("files"), Value::Array(files));
}

#[expect(
    clippy::disallowed_types,
    reason = "serde_json object keys and string values are std String"
)]
fn json_string(text: &str) -> std::string::String {
    std::string::String::from(text)
}

pub(super) fn push_u64(buffer: &mut String, value: u64) {
    let rendered = value.to_compact_string();
    buffer.push_str(rendered.as_str());
}

#[cfg(test)]
mod compiler_options_tests;

#[cfg(test)]
mod runtime_tests;
