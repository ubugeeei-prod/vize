pub(super) const LINT_EXTENSIONS: &[&str] = &[
    "vue", "html", "htm", "js", "mjs", "cjs", "ts", "mts", "cts", "jsx", "tsx", "tsrx",
];

pub(super) const LINT_DEFAULT_PATTERNS: &[&str] = &[
    "./**/*.vue",
    "./**/*.html",
    "./**/*.htm",
    "./**/*.js",
    "./**/*.mjs",
    "./**/*.cjs",
    "./**/*.ts",
    "./**/*.mts",
    "./**/*.cts",
    "./**/*.jsx",
    "./**/*.tsx",
    "./**/*.tsrx",
];

pub(super) const LINT_EXTENSIONS_DISPLAY: &str =
    ".vue, .html, .htm, .js, .mjs, .cjs, .ts, .mts, .cts, .jsx, .tsx, or .tsrx";

pub(super) fn no_lint_files_message(
    patterns: &[vize_shared_lib::String],
) -> vize_shared_lib::String {
    vize_shared_lib::cstr!(
        "No {LINT_EXTENSIONS_DISPLAY} files found matching patterns: {patterns:?}"
    )
}

pub(super) fn unmatched_lint_patterns_message(
    patterns: &[vize_shared_lib::String],
) -> vize_shared_lib::String {
    vize_shared_lib::cstr!(
        "Warning: no {LINT_EXTENSIONS_DISPLAY} files found matching patterns: {patterns:?}"
    )
}

pub(super) fn write_no_files(
    format: vize_linter::OutputFormat,
    patterns: &[vize_shared_lib::String],
) {
    eprintln!("{}", no_lint_files_message(patterns));
    if format == vize_linter::OutputFormat::Json {
        super::stdout::write(vize_linter::format_results(&[], &[], format).as_bytes());
    }
}

/// Output for a run whose inputs were all ignored files: nothing to lint, and
/// an empty JSON result so consumers still parse stdout.
pub(super) fn write_ignored_only(format: vize_linter::OutputFormat) {
    if format == vize_linter::OutputFormat::Json {
        super::stdout::write(vize_linter::format_results(&[], &[], format).as_bytes());
    }
}

pub(super) fn write_unmatched_patterns(patterns: &[vize_shared_lib::String]) {
    eprintln!("{}", unmatched_lint_patterns_message(patterns));
}

/// One warning per explicit file the config's `ignores` excludes, as ESLint
/// reports them; `--no-warn-ignored` silences it.
pub(super) fn write_ignored_files(files: &[vize_shared_lib::String]) -> usize {
    if !files.is_empty() {
        eprintln!(
            "Warning: files ignored because of a matching ignore pattern: {files:?}. Use --no-warn-ignored to suppress this warning."
        );
    }
    files.len()
}

pub(super) fn write_unmatched_explicit_patterns(
    input_patterns: &[vize_shared_lib::String],
    unmatched_patterns: &[vize_shared_lib::String],
) -> usize {
    if !has_explicit_patterns(input_patterns) || unmatched_patterns.is_empty() {
        return 0;
    }
    write_unmatched_patterns(unmatched_patterns);
    unmatched_patterns.len()
}

#[inline]
pub(super) fn has_explicit_patterns(patterns: &[vize_shared_lib::String]) -> bool {
    !patterns.is_empty()
        && (patterns.len() != LINT_DEFAULT_PATTERNS.len()
            || patterns
                .iter()
                .zip(LINT_DEFAULT_PATTERNS)
                .any(|(actual, expected)| actual.as_str() != *expected))
}

#[inline]
pub(super) fn is_lint_extension(extension: &str) -> bool {
    LINT_EXTENSIONS.contains(&extension)
}

#[inline]
pub(super) fn is_standalone_html_extension(extension: &str) -> bool {
    matches!(extension, "html" | "htm")
}

#[inline]
pub(super) fn is_plain_script_extension(extension: &str) -> bool {
    matches!(extension, "js" | "mjs" | "cjs" | "ts" | "mts" | "cts")
}

#[expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
#[cfg(test)]
mod tests {
    use super::{
        LINT_DEFAULT_PATTERNS, LINT_EXTENSIONS, LINT_EXTENSIONS_DISPLAY, has_explicit_patterns,
        unmatched_lint_patterns_message,
    };

    #[test]
    fn default_patterns_cover_each_lint_extension_once() {
        let expected = LINT_EXTENSIONS
            .iter()
            .map(|extension| format!("./**/*.{extension}"))
            .collect::<Vec<_>>();

        assert_eq!(LINT_DEFAULT_PATTERNS, expected.as_slice());
    }

    #[test]
    fn display_text_mentions_each_lint_extension() {
        let display_tokens = LINT_EXTENSIONS_DISPLAY
            .split(|c: char| !c.is_ascii_alphanumeric())
            .filter(|token| !token.is_empty())
            .collect::<Vec<_>>();
        for extension in LINT_EXTENSIONS {
            assert!(
                display_tokens.contains(extension),
                "missing .{extension} from display text"
            );
        }
    }

    #[test]
    fn default_lint_patterns_are_not_explicit() {
        let patterns = LINT_DEFAULT_PATTERNS
            .iter()
            .map(|pattern| vize_shared_lib::String::from(*pattern))
            .collect::<Vec<_>>();

        assert!(!has_explicit_patterns(&patterns));
        assert!(has_explicit_patterns(&[vize_shared_lib::String::from(
            "src/**/*.vue"
        )]));
    }

    #[test]
    fn unmatched_pattern_message_lists_every_empty_input() {
        let output = unmatched_lint_patterns_message(&[
            vize_shared_lib::String::from("src/**/*.{vue,ts}"),
            vize_shared_lib::String::from("packages/*/missing.vue"),
        ]);

        assert_eq!(
            output,
            "Warning: no .vue, .html, .htm, .js, .mjs, .cjs, .ts, .mts, .cts, .jsx, .tsx, or .tsrx files found matching patterns: [\"src/**/*.{vue,ts}\", \"packages/*/missing.vue\"]"
        );
    }
}
