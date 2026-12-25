//! Checks the version a packaged VS Code extension carries for a Vize release.

use serde_json::Value;

const PRE_RELEASE_PROPERTY: &str = r#"Id="Microsoft.VisualStudio.Code.PreRelease" Value="true""#;

/// The Marketplace takes only `major.minor.patch`, so `1.0.0-alpha.1` ships as
/// `0.1000.1`. `.x/support/release/extension-version.ts` owns this mapping.
pub fn extension_version(release: &str) -> Result<String, String> {
    let Some((base, prerelease)) = release.split_once('-') else {
        return Ok(release.to_string());
    };
    let parts = || {
        let major: u32 = base.strip_suffix(".0.0")?.parse().ok()?;
        let (label, number) = prerelease.split_once('.')?;
        let minor = match label {
            "alpha" => 1000,
            "beta" => 1001,
            "rc" => 1002,
            _ => return None,
        };
        Some((major.checked_sub(1)?, minor, number.parse::<u32>().ok()?))
    };
    let (major, minor, number) =
        parts().ok_or_else(|| format!("{release} has no editor extension version"))?;
    Ok(format!("{major}.{minor}.{number}"))
}

/// The packaged manifests must name the same release, and only a prerelease
/// may sit on the pre-release channel.
pub fn assert_packaged_release(
    package_json: &Value,
    vsix_manifest: &str,
    release: &str,
) -> Result<(), String> {
    let version = extension_version(release)?;
    let prerelease = version != release;
    let field = |name: &str| package_json.get(name).and_then(Value::as_str);
    if field("version") != Some(version.as_str()) {
        return Err(format!(
            "version: expected {version:?}, got {:?}",
            field("version")
        ));
    }
    if field("releaseVersion") != prerelease.then_some(release) {
        return Err(format!(
            "releaseVersion does not match release {release}: {:?}",
            field("releaseVersion")
        ));
    }
    if !vsix_manifest.contains(&format!(r#"Version="{version}""#)) {
        return Err(format!("VSIX manifest missing Version={version:?}"));
    }
    if vsix_manifest.contains(PRE_RELEASE_PROPERTY) != prerelease {
        return Err(format!(
            "VSIX for {release} is packaged for the wrong Marketplace channel"
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{PRE_RELEASE_PROPERTY, assert_packaged_release, extension_version};
    use serde_json::json;

    #[test]
    fn a_prerelease_has_a_numeric_extension_version() {
        for (release, extension) in [
            ("0.935.0", "0.935.0"),
            ("1.0.0", "1.0.0"),
            ("1.0.0-alpha.1", "0.1000.1"),
            ("1.0.0-beta.0", "0.1001.0"),
            ("1.0.0-rc.12", "0.1002.12"),
        ] {
            assert_eq!(extension_version(release).as_deref(), Ok(extension));
        }
        for release in [
            "1.0.0-alpha",
            "0.2.0-beta.1",
            "1.0.0-canary.1",
            "0.0.0-rc.1",
        ] {
            assert!(extension_version(release).is_err(), "{release}");
        }
    }

    #[test]
    fn a_stable_package_carries_only_its_own_version() {
        let package = json!({ "version": "0.935.0" });
        let manifest = r#"<Identity Version="0.935.0" />"#;
        assert!(assert_packaged_release(&package, manifest, "0.935.0").is_ok());
        assert!(assert_packaged_release(&package, manifest, "0.936.0").is_err());
        let channel = format!("{manifest}<Property {PRE_RELEASE_PROPERTY} />");
        assert!(assert_packaged_release(&package, &channel, "0.935.0").is_err());
    }

    #[test]
    fn a_prerelease_package_names_its_release_and_channel() {
        let package = json!({ "version": "0.1000.1", "releaseVersion": "1.0.0-alpha.1" });
        let stable = r#"<Identity Version="0.1000.1" />"#;
        let manifest = format!("{stable}<Property {PRE_RELEASE_PROPERTY} />");
        assert!(assert_packaged_release(&package, &manifest, "1.0.0-alpha.1").is_ok());
        assert!(assert_packaged_release(&package, stable, "1.0.0-alpha.1").is_err());
        let unnamed = json!({ "version": "0.1000.1" });
        assert!(assert_packaged_release(&unnamed, &manifest, "1.0.0-alpha.1").is_err());
    }
}
