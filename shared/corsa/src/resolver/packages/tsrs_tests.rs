//! Installed tsrs runtime selection, including the Windows executable layout.

use super::{resolve_tsrs_package, tsrs_package_for_target, tsrs_platform_package};
use std::fs;
use tempfile::TempDir;

#[test]
fn published_tsrs_platforms_map_to_their_owned_packages() {
    for (os, arch, musl, package) in [
        ("macos", "aarch64", false, "darwin-arm64"),
        ("macos", "x86_64", false, "darwin-x64"),
        ("windows", "aarch64", false, "win32-arm64"),
        ("windows", "x86_64", false, "win32-x64"),
        ("linux", "aarch64", false, "linux-arm64-gnu"),
        ("linux", "aarch64", true, "linux-arm64-musl"),
        ("linux", "x86_64", false, "linux-x64-gnu"),
        ("linux", "x86_64", true, "linux-x64-musl"),
    ] {
        assert_eq!(
            tsrs_package_for_target(os, arch, musl),
            Some(vize_carton::cstr!("@tsrs/{package}").as_str()),
        );
    }
    assert_eq!(tsrs_package_for_target("windows", "x86", false), None);
    assert_eq!(tsrs_package_for_target("freebsd", "x86_64", false), None);
}

#[test]
fn installed_tsrs_resolves_its_platform_executable_and_rejects_mismatches() {
    let Some(platform) = tsrs_platform_package() else {
        return;
    };
    let root = TempDir::new().unwrap();
    let package = root.path().join("node_modules/tsrs");
    let native = root.path().join("node_modules").join(platform);
    fs::create_dir_all(&package).unwrap();
    fs::create_dir_all(&native).unwrap();
    fs::write(
        package.join("package.json"),
        &*vize_carton::cstr!(
            r#"{{"name":"tsrs","optionalDependencies":{{"{platform}":"7.1.0-rc.2"}}}}"#,
        ),
    )
    .unwrap();
    let manifest = native.join("package.json");
    fs::write(
        &manifest,
        &*vize_carton::cstr!(r#"{{"name":"{platform}","version":"7.1.0-rc.2"}}"#),
    )
    .unwrap();
    // Exercise the Windows executable spelling on every test runner.
    let binary = native.join("tsrs.exe");
    fs::write(&binary, "").unwrap();
    assert_eq!(
        resolve_tsrs_package(&package).unwrap(),
        binary.canonicalize().unwrap()
    );

    fs::write(
        &manifest,
        &*vize_carton::cstr!(r#"{{"name":"{platform}","version":"7.1.0-rc.1"}}"#),
    )
    .unwrap();
    assert!(resolve_tsrs_package(&package).is_err());
    fs::write(
        &manifest,
        r#"{"name":"@tsrs/foreign","version":"7.1.0-rc.2"}"#,
    )
    .unwrap();
    assert!(resolve_tsrs_package(&package).is_err());
    fs::write(
        &manifest,
        &*vize_carton::cstr!(r#"{{"name":"{platform}","version":"7.1.0-rc.2"}}"#),
    )
    .unwrap();
    fs::remove_file(binary).unwrap();
    assert!(resolve_tsrs_package(&package).is_err());
}
