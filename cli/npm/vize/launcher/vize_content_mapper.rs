//! `bin/vize-content-mapper.exe`: the Windows twin of `bin/vize-content-mapper`.
//!
//! TypeScript hosts start `./bin/vize-content-mapper` from the `vize`
//! package. On Windows, Rust's `Command` and Go's `exec.LookPath` both find
//! this `.exe` next to the extension-less shell script. It runs the `vize.exe`
//! shipped in the installed `@vizejs/native-<platform>` package, preferring its
//! smaller protocol-only executable when present. The mapper
//! answers `initialize` without starting Node first. Any layout it cannot
//! prove goes to the Node launcher (`node bin/vize content-mapper`), which
//! serves the same protocol.
//!
//! Packages are found the way Node's `require()` finds them: from the real
//! path of the requiring package, through each ancestor's `node_modules`.
//! Every package must be the same release as this one.
//!
//! Std only, built with plain `rustc` (tools/support/github/
//! build-content-mapper-launcher.ts). It also builds on Unix, where it
//! `exec`s, so the resolution tests run on every host.

use std::env;
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, exit};

fn main() {
    let args: Vec<OsString> = env::args_os().skip(1).collect();
    let Some(bin_dir) = env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_path_buf))
    else {
        eprintln!("vize-content-mapper: cannot locate the vize package");
        exit(1);
    };
    if env::var_os("NAPI_RS_NATIVE_LIBRARY_PATH").is_none_or(|path| path.is_empty()) {
        for executable in native_executables(&bin_dir) {
            let mut command = Command::new(&executable);
            if executable.file_name() != Some(std::ffi::OsStr::new(MAPPER_EXECUTABLE)) {
                command.arg("content-mapper");
            }
            command.arg("--reply-when-ready").args(&args);
            // A candidate that cannot start (another architecture) leaves
            // stdin untouched, so the next one still serves the whole stream.
            if let Some(code) = run(command) {
                exit(code);
            }
        }
    }
    // The Node launcher: $NODE (npm sets it for scripts), then node on PATH,
    // then bun on PATH (a Bun-only machine; the launcher runs on Bun).
    let program = ["NODE", "npm_node_execpath"]
        .into_iter()
        .filter_map(env::var_os)
        .find(|path| Path::new(path).is_file())
        .unwrap_or_else(|| OsString::from("node"));
    for runtime in [program, OsString::from("bun")] {
        let mut node = Command::new(runtime);
        node.arg(bin_dir.join("vize"))
            .arg("content-mapper")
            .args(&args);
        if let Some(code) = run(node) {
            exit(code);
        }
    }
    eprintln!(
        "vize-content-mapper: no native vize executable matches this install, \
         and no node or bun was found to run the Node launcher (set NODE or PATH)"
    );
    exit(127);
}

/// Runs `command` with this process's stdio and returns its whole exit code,
/// or `None` when it cannot start.
#[cfg(windows)]
fn run(mut command: Command) -> Option<i32> {
    Some(command.status().ok()?.code().unwrap_or(1))
}

#[cfg(unix)]
fn run(mut command: Command) -> Option<i32> {
    use std::os::unix::process::CommandExt;
    // `exec` only returns when the program cannot start.
    let _ = command.exec();
    None
}

/// The installed native executables to try, best first. Empty when any
/// package is missing, stale or overridden by a locally built binding.
fn native_executables(bin_dir: &Path) -> Vec<PathBuf> {
    let Some(package) = bin_dir.parent().and_then(real_path) else {
        return Vec::new();
    };
    let Some(version) = package_version(&package) else {
        return Vec::new();
    };
    let Some(native) = find_package(&package, "@vizejs/native").and_then(|dir| real_path(&dir))
    else {
        return Vec::new();
    };
    if package_version(&native).as_deref() != Some(version.as_str()) || has_local_binding(&native) {
        return Vec::new();
    }
    platforms()
        .into_iter()
        .filter_map(|platform| {
            let dir = find_package(&native, &format!("@vizejs/native-{platform}"))?;
            let dir = real_path(&dir)?;
            if package_version(&dir).as_deref() != Some(version.as_str()) {
                return None;
            }
            Some(dir)
        })
        .flat_map(|dir| [dir.join(MAPPER_EXECUTABLE), dir.join(EXECUTABLE)])
        .filter(|executable| executable.is_file())
        .collect()
}

#[cfg(windows)]
const MAPPER_EXECUTABLE: &str = "vize-content-mapper.exe";
#[cfg(not(windows))]
const MAPPER_EXECUTABLE: &str = "vize-content-mapper";

#[cfg(windows)]
const EXECUTABLE: &str = "vize.exe";
#[cfg(not(windows))]
const EXECUTABLE: &str = "vize";

/// `<ancestor>/node_modules/<name>` for the nearest ancestor of `start` that
/// has it, skipping ancestors that are themselves `node_modules`.
fn find_package(start: &Path, name: &str) -> Option<PathBuf> {
    start
        .ancestors()
        .filter(|dir| dir.file_name().is_none_or(|leaf| leaf != "node_modules"))
        .map(|dir| dir.join("node_modules").join(name))
        .find(|dir| dir.join("package.json").is_file())
}

/// A locally built `vize-vitrine.<platform>.node` wins in Node's loader.
fn has_local_binding(native: &Path) -> bool {
    fs::read_dir(native).is_ok_and(|entries| {
        entries.filter_map(Result::ok).any(|entry| {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            name.starts_with("vize-vitrine.") && name.ends_with(".node")
        })
    })
}

/// The first `"version"` string in `<dir>/package.json`.
fn package_version(dir: &Path) -> Option<String> {
    let text = fs::read_to_string(dir.join("package.json")).ok()?;
    let rest = &text[text.find("\"version\"")? + "\"version\"".len()..];
    let rest = rest.trim_start().strip_prefix(':')?.trim_start();
    let rest = rest.strip_prefix('"')?;
    let version = &rest[..rest.find('"')?];
    (!version.is_empty()).then(|| version.to_owned())
}

/// The real path, without Windows' `\\?\` prefix for a drive path, so Node
/// and child processes see an ordinary path.
fn real_path(path: &Path) -> Option<PathBuf> {
    let real = fs::canonicalize(path).ok()?;
    let text = real.to_str()?;
    match text.strip_prefix(r"\\?\") {
        Some(drive) if !drive.starts_with("UNC\\") => Some(PathBuf::from(drive)),
        _ => Some(real),
    }
}

#[cfg(windows)]
fn platforms() -> Vec<&'static str> {
    // x64 programs also run on Windows on Arm, so x64 is always a candidate.
    if machine_is_arm64() {
        vec!["win32-arm64-msvc", "win32-x64-msvc"]
    } else {
        vec!["win32-x64-msvc", "win32-arm64-msvc"]
    }
}

/// Whether the machine (not this possibly emulated process) is Arm64.
/// `IsWow64Process2` is looked up at run time: older Windows lacks it.
#[cfg(windows)]
fn machine_is_arm64() -> bool {
    use std::ffi::c_void;
    type IsWow64Process2 = unsafe extern "system" fn(*mut c_void, *mut u16, *mut u16) -> i32;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCurrentProcess() -> *mut c_void;
        fn GetModuleHandleW(name: *const u16) -> *mut c_void;
        fn GetProcAddress(module: *mut c_void, name: *const u8) -> *mut c_void;
    }
    const IMAGE_FILE_MACHINE_ARM64: u16 = 0xAA64;
    let kernel32: Vec<u16> = "kernel32.dll\0".encode_utf16().collect();
    // SAFETY: both strings are NUL-terminated and outlive the calls;
    // kernel32 stays loaded for the life of every process.
    let address = unsafe {
        let module = GetModuleHandleW(kernel32.as_ptr());
        if module.is_null() {
            return false;
        }
        GetProcAddress(module, c"IsWow64Process2".as_ptr().cast())
    };
    if address.is_null() {
        return false;
    }
    // SAFETY: the exported symbol has this documented signature.
    let is_wow64_process2: IsWow64Process2 = unsafe { std::mem::transmute(address) };
    let (mut process, mut machine) = (0_u16, 0_u16);
    // SAFETY: the pseudo handle is always valid; both out-pointers are live.
    let ok = unsafe { is_wow64_process2(GetCurrentProcess(), &raw mut process, &raw mut machine) };
    ok != 0 && machine == IMAGE_FILE_MACHINE_ARM64
}

#[cfg(not(windows))]
fn platforms() -> Vec<&'static str> {
    let platform = match (env::consts::OS, env::consts::ARCH) {
        ("macos", "aarch64") => "darwin-arm64",
        ("macos", "x86_64") => "darwin-x64",
        ("linux", "x86_64") if is_musl() => "linux-x64-musl",
        ("linux", "x86_64") => "linux-x64-gnu",
        ("linux", "aarch64") if is_musl() => "linux-arm64-musl",
        ("linux", "aarch64") => "linux-arm64-gnu",
        _ => return Vec::new(),
    };
    vec![platform]
}

#[cfg(not(windows))]
fn is_musl() -> bool {
    match fs::read("/usr/bin/ldd") {
        Ok(ldd) => ldd.windows(4).any(|window| window == b"musl"),
        Err(_) => fs::read_dir("/lib").is_ok_and(|entries| {
            entries
                .filter_map(Result::ok)
                .any(|entry| entry.file_name().to_string_lossy().starts_with("ld-musl-"))
        }),
    }
}
