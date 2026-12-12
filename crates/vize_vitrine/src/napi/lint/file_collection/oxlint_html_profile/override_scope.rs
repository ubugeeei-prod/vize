//! Admit only closed positive source globs that cannot select an HTML or TSRX original.
//!
//! This does not resolve an override. Ordinary source overrides stay with the real
//! Oxlint host; matching or ambiguous native-original overrides remain unqualified.

use serde_json::Value;

pub(super) fn excludes_native_originals(value: &Value) -> bool {
    let Some(entries) = value.as_array() else {
        return false;
    };
    entries.iter().all(|entry| {
        let Some(object) = entry.as_object() else {
            return false;
        };
        if object
            .keys()
            .any(|key| !matches!(key.as_str(), "files" | "rules"))
            || object.get("rules").is_some_and(|rules| !rules.is_object())
        {
            return false;
        }
        let Some(files) = object.get("files").and_then(Value::as_array) else {
            return false;
        };
        !files.is_empty()
            && files
                .iter()
                .all(|file| file.as_str().is_some_and(ordinary_source_glob))
    })
}

fn ordinary_source_glob(pattern: &str) -> bool {
    // A positive POSIX glob in this grammar must match its literal final suffix.
    // Reject negation, escaping, alternation and character classes rather than
    // guessing their host meaning. None of these suffixes is html, htm or tsrx.
    pattern.bytes().all(|byte| {
        byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-' | b'.' | b'/' | b'*')
    }) && pattern
        .split('/')
        .all(|part| !part.is_empty() && part != "..")
        && [
            ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts", ".vue",
        ]
        .iter()
        .any(|suffix| pattern.ends_with(suffix))
}
