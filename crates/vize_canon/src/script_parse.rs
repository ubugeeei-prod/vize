use oxc_span::SourceType;
use vize_carton::{String, ToCompactString, profile};
use vize_croquis::script_parser::{ScriptParses, with_shared_parse};

pub(crate) fn is_typescript_lang(lang: &str) -> bool {
    matches!(lang, "ts" | "tsx" | "mts" | "cts")
}

/// Whether every authored script has native TypeScript syntax diagnostics,
/// independently of the JavaScript `checkJs` mapping gate.
pub fn supports_native_script_syntax(descriptor: &vize_atelier_sfc::SfcDescriptor<'_>) -> bool {
    let blocks = [descriptor.script.as_ref(), descriptor.script_setup.as_ref()];
    blocks.iter().any(Option::is_some)
        && blocks
            .into_iter()
            .flatten()
            .all(|block| block.lang.as_deref().is_some_and(is_typescript_lang))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ScriptParseDiagnostic {
    pub message: String,
    pub start: u32,
    pub end: u32,
}

pub(crate) fn collect_script_parse_diagnostics(
    parses: Option<&ScriptParses<'_>>,
    source: &str,
    source_offset: u32,
    lang: Option<&str>,
) -> Vec<ScriptParseDiagnostic> {
    let source_type = script_source_type(lang);
    let (mut diagnostics, panicked) = profile!(
        "canon.script.parse_errors",
        with_shared_parse(parses, source, source_type, |parsed| {
            let diagnostics: Vec<ScriptParseDiagnostic> = parsed
                .diagnostics
                .iter()
                .map(|error| {
                    let (local_start, local_end) = diagnostic_span(error, source.len());
                    ScriptParseDiagnostic {
                        message: error.to_compact_string(),
                        start: source_offset + local_start,
                        end: source_offset + local_end,
                    }
                })
                .collect();
            (diagnostics, parsed.panicked)
        })
    );

    if panicked && diagnostics.is_empty() {
        let fallback_end = source_offset + (source.len() as u32).max(1);
        diagnostics.push(ScriptParseDiagnostic {
            message: "Parser panicked while parsing script".into(),
            start: source_offset,
            end: fallback_end,
        });
    }

    diagnostics
}

/// Where TypeScript reports the syntax errors of a checked JavaScript block by
/// itself: it reads the block as TypeScript, and the parser recovers from every
/// error, so none is noticed in generated code.
pub(crate) fn natively_reported_starts(
    parses: Option<&ScriptParses<'_>>,
    source: &str,
    source_offset: u32,
    lang: Option<&str>,
) -> Vec<u32> {
    let lang = if lang.map(str::trim) == Some("jsx") {
        Some("tsx")
    } else {
        lang
    };
    let source_type = script_source_type(lang);
    if with_shared_parse(parses, source, source_type, |parsed| parsed.panicked) {
        return Vec::new();
    }
    collect_script_parse_diagnostics(parses, source, source_offset, lang)
        .into_iter()
        .map(|diagnostic| diagnostic.start)
        .collect()
}

/// Whether the parser stops before the end of `source`, read as TypeScript or,
/// unless `plain_typescript`, as TSX.
pub(crate) fn parser_gives_up(source: &str, plain_typescript: bool) -> bool {
    let source_type = if plain_typescript {
        SourceType::ts()
    } else {
        SourceType::tsx()
    };
    with_shared_parse(None, source, source_type, |parsed| parsed.panicked)
}

/// Resolve the oxc [`SourceType`] for an SFC `<script>` block's `lang`.
///
/// `<script lang="tsx">` / `<script lang="jsx">` must parse with JSX enabled so
/// embedded JSX (a Vue JSX/TSX render function in a `.vue` script block) is
/// accepted rather than reported as a spurious parse error — which would
/// otherwise report false syntax errors on the script body (#1498).
/// Every other `lang` (the absent /
/// empty / `ts` / `js` / unknown case) keeps the prior plain-TypeScript dialect
/// unchanged, so an accidental `<` in a non-JSX script still surfaces as an
/// error and existing SFCs parse byte-identically.
///
/// The JSX dialects stay TypeScript-flavored (`tsx()` keeps TS syntax; `jsx()`
/// is JS-flavored) to match how the Vize JSX virtual-TS lowering re-emits the
/// script body, and mirrors `vize_maestro`'s `script_source_type` so the LSP
/// single-document parse-diagnostic lane and this batch lane agree.
#[inline]
pub(crate) fn script_source_type(lang: Option<&str>) -> SourceType {
    match lang.map(|value| value.trim()) {
        Some("tsx") => SourceType::tsx(),
        Some("jsx") => SourceType::jsx(),
        _ => SourceType::ts(),
    }
}

fn diagnostic_span(error: &oxc_diagnostics::OxcDiagnostic, source_len: usize) -> (u32, u32) {
    let fallback_end = source_len.max(1);
    // `OxcDiagnostic::labels` is an `oxc_diagnostics::Labels` since OXC 0.142
    // (it was `Option<Vec<LabeledSpan>>`); it derefs to a slice, and "no labels"
    // is now the empty slice rather than `None`. `LabeledSpan::offset` / `len`
    // also went `usize` -> `u32` in the same bump.
    let Some(label) = error
        .labels
        .iter()
        .find(|label| label.primary())
        .or_else(|| error.labels.first())
    else {
        return (0, fallback_end as u32);
    };

    let start = (label.offset() as usize).min(source_len);
    let end = start
        .saturating_add(label.len().max(1) as usize)
        .min(fallback_end);
    (start as u32, end.max(start + 1) as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    // A Vue JSX render function inside a `<script lang="tsx">` block. Parsing it
    // as plain TypeScript would reject the `<button>` as a syntax error; the
    // `tsx` dialect must accept it. (#1498)
    const JSX_BODY: &str = "const label: string = 'hi';\nconst vnode = <button>{label}</button>;\n";

    #[test]
    fn tsx_lang_accepts_embedded_jsx_without_parse_error() {
        let diagnostics = collect_script_parse_diagnostics(None, JSX_BODY, 0, Some("tsx"));
        assert_eq!(
            diagnostics,
            vec![],
            "tsx script with JSX must parse cleanly, got: {diagnostics:?}"
        );
    }

    #[test]
    fn jsx_lang_accepts_embedded_jsx_without_parse_error() {
        // `jsx` blocks carry no type annotations; drop the `: string`.
        let body = "const label = 'hi';\nconst vnode = <button>{label}</button>;\n";
        let diagnostics = collect_script_parse_diagnostics(None, body, 0, Some("jsx"));
        assert_eq!(
            diagnostics,
            vec![],
            "jsx script with JSX must parse cleanly, got: {diagnostics:?}"
        );
    }

    #[test]
    fn plain_ts_lang_still_rejects_jsx() {
        // The default dialect stays non-JSX so a stray `<` in a plain TS script
        // is still surfaced rather than silently accepted. A `ts` block, an
        // absent lang, and an unknown lang all keep the prior behavior.
        for lang in [Some("ts"), None, Some("scss")] {
            let diagnostics = collect_script_parse_diagnostics(None, JSX_BODY, 0, lang);
            assert!(
                !diagnostics.is_empty(),
                "non-JSX dialect (lang={lang:?}) must reject embedded JSX"
            );
        }
    }

    #[test]
    fn source_offset_is_added_to_diagnostic_range() {
        // Offsets are relative to the SFC file: the block offset must shift the
        // reported range. Compare the same broken script at offset 0 vs 100.
        let broken = "const x: = 1;\n";
        let base = collect_script_parse_diagnostics(None, broken, 0, Some("ts"));
        let shifted = collect_script_parse_diagnostics(None, broken, 100, Some("ts"));
        assert_eq!(base.len(), shifted.len());
        assert!(!base.is_empty());
        assert_eq!(shifted[0].start, base[0].start + 100);
        assert_eq!(shifted[0].end, base[0].end + 100);
    }

    #[test]
    fn source_type_selects_jsx_dialect_only_for_jsx_langs() {
        assert!(script_source_type(Some("tsx")).is_jsx());
        assert!(script_source_type(Some("jsx")).is_jsx());
        assert!(script_source_type(Some("tsx")).is_typescript());
        assert!(!script_source_type(Some("jsx")).is_typescript());

        // Non-JSX dialects: TypeScript, no JSX.
        assert!(script_source_type(Some("ts")).is_typescript());
        assert!(!script_source_type(Some("ts")).is_jsx());
        assert!(!script_source_type(None).is_jsx());
        assert!(!script_source_type(Some("scss")).is_jsx());
        // Whitespace around the lang is tolerated.
        assert!(script_source_type(Some("  tsx  ")).is_jsx());
    }
}

#[cfg(feature = "authored-script-diagnostics")]
pub(crate) mod observed;
