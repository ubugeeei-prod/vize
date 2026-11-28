//! Package and subpath spelling shared by type and value resolution.

use vize_carton::{String, ToCompactString};

/// Split `@scope/name/sub/path` / `name/sub/path` into package name and
/// subpath.
pub(in crate::script::context) fn split_package_specifier(
    specifier: &str,
) -> Option<(String, String)> {
    let segment_count = if specifier.starts_with('@') { 2 } else { 1 };
    let mut split_at = 0;
    let mut seen = 0;
    for (index, byte) in specifier.bytes().enumerate() {
        if byte == b'/' {
            seen += 1;
            if seen == segment_count {
                split_at = index;
                break;
            }
        }
    }
    if seen < segment_count {
        split_at = specifier.len();
    }
    let (package, subpath) = specifier.split_at_checked(split_at)?;
    if package.is_empty() {
        return None;
    }
    let subpath = subpath.trim_start_matches('/');
    Some((package.to_compact_string(), subpath.to_compact_string()))
}
