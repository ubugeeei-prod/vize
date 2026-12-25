//! The VS Code extension version of a release.

use vize_shared_lib::{String, cstr};

use crate::commands::release_channel::prerelease;

/// The Marketplace takes only `major.minor.patch`, so `1.0.0-alpha.1` ships as
/// `0.1000.1`. The release tooling in `.x/support/release/extension-version.ts`
/// owns this mapping.
pub(super) fn marketplace_version(release: &str) -> String {
    let minor = match prerelease(release) {
        Some(("alpha", number)) => Some((1000, number)),
        Some(("beta", number)) => Some((1001, number)),
        Some(("rc", number)) => Some((1002, number)),
        _ => None,
    };
    let major = release
        .split_once(".0.0-")
        .and_then(|(major, _)| major.parse::<u32>().ok()?.checked_sub(1));
    match (major, minor) {
        (Some(major), Some((minor, number))) => cstr!("{major}.{minor}.{number}"),
        _ => release.into(),
    }
}

#[cfg(test)]
mod tests {
    use super::marketplace_version;

    #[test]
    fn a_prerelease_has_a_numeric_extension_version() {
        for (release, extension) in [
            ("0.935.0", "0.935.0"),
            ("1.0.0", "1.0.0"),
            ("1.0.0-alpha.1", "0.1000.1"),
            ("1.0.0-beta.0", "0.1001.0"),
            ("1.0.0-rc.12", "0.1002.12"),
            ("2.0.0-alpha.3", "1.1000.3"),
        ] {
            assert_eq!(marketplace_version(release), extension, "{release}");
        }
    }
}
