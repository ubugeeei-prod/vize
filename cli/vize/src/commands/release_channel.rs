//! The npm channel a release version is published on.

/// The npm dist-tag a release is published under. The prereleases of 1.0.0 are
/// published as `latest`; any other prerelease CLI must follow its own tag,
/// because `latest` still names the older stable release.
pub fn npm_tag(version: &str) -> &'static str {
    if version.starts_with("1.0.0-") {
        return "latest";
    }
    match prerelease(version) {
        Some(("alpha", _)) => "alpha",
        Some(("beta", _)) => "beta",
        Some(("rc", _)) => "rc",
        _ => "latest",
    }
}

/// The dist-tag of the running CLI.
pub fn cli_npm_tag() -> &'static str {
    npm_tag(env!("CARGO_PKG_VERSION"))
}

/// The label and number of `major.minor.patch-label.number`.
pub fn prerelease(version: &str) -> Option<(&str, u32)> {
    let (label, number) = version.split_once('-')?.1.split_once('.')?;
    Some((label, number.parse().ok()?))
}

#[cfg(test)]
mod tests {
    use super::npm_tag;

    #[test]
    fn a_prerelease_follows_its_own_npm_tag() {
        for (version, tag) in [
            ("0.935.0", "latest"),
            ("1.0.0", "latest"),
            ("1.0.0-alpha.2", "latest"),
            ("1.0.0-rc.1", "latest"),
            ("1.1.0-alpha.1", "alpha"),
            ("2.0.0-beta.2", "beta"),
            ("2.0.0-rc.12", "rc"),
        ] {
            assert_eq!(npm_tag(version), tag, "{version}");
        }
    }
}
