//! JSX diagnostics use the same native document and mapping as navigation.

use super::{position::virtual_range_to_source, service::JsxService, virtual_ts::JsxVirtualTs};
use crate::ide::{IdeContext, diagnostics::sources};
use std::{ops::Range as ByteRange, sync::Arc};
use tower_lsp::lsp_types::{Diagnostic, DiagnosticSeverity, Position, Range};
use vize_compiler_jsx::{
    JsxLang, lower_source_for_typecheck,
    parse::{parse_module, prepare_source_for_parse},
};
use vize_shared_lib::{cstr, line_index::LineBreaks};
use vize_typechecker_session::CorsaBridge;

impl JsxService {
    /// Type diagnostics surfaced from JSX virtual TS through Corsa. Diagnostics
    /// outside authored mappings (such as the ambient preamble) are dropped.
    pub async fn diagnostics(
        ctx: &IdeContext<'_>,
        corsa_bridge: Option<Arc<CorsaBridge>>,
    ) -> Vec<Diagnostic> {
        let Some(bridge) = corsa_bridge else {
            return vec![];
        };
        if !bridge.is_initialized() {
            return vec![];
        }
        let Some((virtual_ts, uri)) =
            super::service_project::open_virtual_project(ctx, &bridge).await
        else {
            return vec![];
        };
        // The project's options decide what is reported, not the fact that the
        // file is open for hover.
        if !virtual_ts.reports_diagnostics {
            return vec![];
        }

        let Ok(corsa_diags) = bridge.get_diagnostics(&uri).await else {
            return vec![];
        };

        corsa_diags
            .into_iter()
            .filter_map(|diag| {
                if is_generated_project_import_extension(&virtual_ts.code, &diag) {
                    return None;
                }
                // Skip "declared but never used" noise on the synthesized sink
                // helper and any other internal `__vize_` symbol.
                let is_unused = diag.message.contains("is declared but")
                    && (diag.message.contains("never read") || diag.message.contains("never used"));
                if is_unused && diag.message.contains("'__vize") {
                    return None;
                }

                let (start_line, end_line, start_char, end_char) = virtual_range_to_source(
                    &virtual_ts,
                    &ctx.content,
                    diag.range.start.line,
                    diag.range.start.character,
                    diag.range.end.line,
                    diag.range.end.character,
                )?;
                if is_rewritten_project_import_extension(
                    &virtual_ts.code,
                    &ctx.content,
                    &diag,
                    (start_line, end_line, start_char, end_char),
                ) {
                    return None;
                }

                Some(Diagnostic {
                    range: Range {
                        start: Position {
                            line: start_line,
                            character: start_char,
                        },
                        end: Position {
                            line: end_line,
                            character: end_char,
                        },
                    },
                    severity: diag.severity.map(|s| match s {
                        1 => DiagnosticSeverity::ERROR,
                        2 => DiagnosticSeverity::WARNING,
                        3 => DiagnosticSeverity::INFORMATION,
                        _ => DiagnosticSeverity::HINT,
                    }),
                    message: authored_message(&virtual_ts, &diag, &ctx.content),
                    code: diag
                        .code
                        .map(crate::ide::diagnostics::corsa::corsa_diagnostic_code),
                    source: Some(sources::TYPE_CHECKER.to_string()),
                    ..Default::default()
                })
            })
            .collect()
    }
}

/// Name a missing component prop the way `vize check` does. TypeScript prints
/// the whole generated props type instead.
fn authored_message(
    projection: &JsxVirtualTs,
    diagnostic: &vize_typechecker_session::corsa_bridge::LspDiagnostic,
    authored: &str,
) -> String {
    if diagnostic_code(diagnostic) == Some(2345)
        && is_component_props_argument(projection, diagnostic)
        && let Some(property) =
            vize_typechecker::component_check_display::missing_component_prop(&diagnostic.message)
    {
        return cstr!("Missing required prop `{property}`.").into();
    }
    crate::ide::diagnostics::corsa::rewrite_corsa_message(&diagnostic.message, authored)
}

/// Whether `diagnostic` covers the props object of a generated component check,
/// `__vize_jsx_component__(Tag)({ ... })`. That object has a mapping of its own;
/// an argument of an authored call lies inside a larger one.
fn is_component_props_argument(
    projection: &JsxVirtualTs,
    diagnostic: &vize_typechecker_session::corsa_bridge::LspDiagnostic,
) -> bool {
    let Some(range) = diagnostic_byte_range(&projection.code, diagnostic) else {
        return false;
    };
    let import_map = &projection.import_source_map;
    let start = import_map.get_original_offset(range.start as u32) as usize;
    let end = import_map.get_original_offset(range.end as u32) as usize;
    projection
        .code
        .get(..range.start)
        .is_some_and(|before| before.ends_with(")("))
        && projection
            .mappings
            .iter()
            .any(|mapping| mapping.gen_range == (start..end))
}

/// Whether the JSX compiler gives up on `source`. Its virtual TypeScript is
/// then the unparsed text, so every type error in it is noise. An error that
/// the parser or the lowering recovers from keeps the program's type errors.
#[cold]
pub(in crate::ide) fn is_unparsed(source: &str, path: &str) -> bool {
    let allocator = vize_shared_lib::Allocator::new();
    let lang = JsxLang::from_path(path);
    let prepared = prepare_source_for_parse(source, lang);
    parse_module(allocator.as_oxc(), &prepared, lang).panicked
        && lower_source_for_typecheck(&allocator, allocator.as_oxc(), source, lang)
            .roots
            .is_empty()
}

fn is_generated_project_import_extension(
    generated: &str,
    diagnostic: &vize_typechecker_session::corsa_bridge::LspDiagnostic,
) -> bool {
    let Some(range) = diagnostic_byte_range(generated, diagnostic) else {
        return false;
    };
    vize_typechecker::projection::assemble::is_generated_project_import_extension_at(
        generated,
        diagnostic_code(diagnostic),
        &diagnostic.message,
        range.start,
        range.end,
    )
}

fn is_rewritten_project_import_extension(
    generated: &str,
    authored: &str,
    diagnostic: &vize_typechecker_session::corsa_bridge::LspDiagnostic,
    authored_range: super::position::LspRangeParts,
) -> bool {
    let Some(generated_range) = diagnostic_byte_range(generated, diagnostic) else {
        return false;
    };
    let (start_line, end_line, start_character, end_character) = authored_range;
    let Some(authored_start) =
        LineBreaks::Lsp.position_to_offset(authored, start_line, start_character)
    else {
        return false;
    };
    let authored_end = LineBreaks::Lsp
        .position_to_offset(authored, end_line, end_character)
        .unwrap_or(authored_start);
    if diagnostic_code(diagnostic) != Some(5097)
        || !diagnostic.message.contains("allowImportingTsExtensions")
    {
        return false;
    }
    let Some(generated) = quoted_specifier_at(generated, generated_range) else {
        return false;
    };
    let Some(authored) = quoted_specifier_at(authored, authored_start..authored_end) else {
        return false;
    };
    has_typescript_extension(generated) && !has_typescript_extension(authored)
}

fn quoted_specifier_at(source: &str, range: ByteRange<usize>) -> Option<&str> {
    let start = range.start.min(source.len());
    let end = range.end.min(source.len()).max(start);
    let line_start = source
        .get(..start)?
        .rfind(['\n', '\r'])
        .map_or(0, |at| at + 1);
    let line_end = source
        .get(start..)?
        .find(['\n', '\r'])
        .map_or(source.len(), |at| start + at);
    let line = source.get(line_start..line_end)?;
    let local_start = start - line_start;
    let local_end = end - line_start;
    let mut quote: Option<(char, usize)> = None;
    let mut escaped = false;

    for (offset, character) in line.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        if character == '\\' {
            escaped = true;
            continue;
        }
        match quote {
            Some((delimiter, open)) if character == delimiter => {
                let close = offset + character.len_utf8();
                if open <= local_end && local_start <= close {
                    return line.get(open + delimiter.len_utf8()..offset);
                }
                quote = None;
            }
            None if matches!(character, '\'' | '"' | '`') => quote = Some((character, offset)),
            _ => {}
        }
    }
    None
}

fn has_typescript_extension(specifier: &str) -> bool {
    let path = specifier
        .split_once(['?', '#'])
        .map_or(specifier, |(path, _)| path);
    [".ts", ".tsx", ".mts", ".cts"]
        .into_iter()
        .any(|extension| path.ends_with(extension))
}

fn diagnostic_code(
    diagnostic: &vize_typechecker_session::corsa_bridge::LspDiagnostic,
) -> Option<u32> {
    diagnostic.code.as_ref().and_then(|code| match code {
        serde_json::Value::Number(number) => {
            number.as_u64().and_then(|value| value.try_into().ok())
        }
        serde_json::Value::String(text) => text.trim_start_matches("TS").parse().ok(),
        _ => None,
    })
}

fn diagnostic_byte_range(
    generated: &str,
    diagnostic: &vize_typechecker_session::corsa_bridge::LspDiagnostic,
) -> Option<ByteRange<usize>> {
    let start = LineBreaks::Lsp.position_to_offset(
        generated,
        diagnostic.range.start.line,
        diagnostic.range.start.character,
    )?;
    let end = LineBreaks::Lsp
        .position_to_offset(
            generated,
            diagnostic.range.end.line,
            diagnostic.range.end.character,
        )
        .unwrap_or(start);
    Some(start..end)
}

#[cfg(test)]
mod tests {
    use super::{
        authored_message, is_generated_project_import_extension,
        is_rewritten_project_import_extension, is_unparsed, parse_module,
    };
    use crate::ide::jsx::{
        position::source_offset_to_position, virtual_ts::generate_jsx_virtual_ts,
    };
    use vize_compiler_jsx::JsxLang;
    use vize_typechecker_session::corsa_bridge::{LspDiagnostic, LspPosition, LspRange};

    const MESSAGE: &str = "An import path can only end with a '.ts' extension when 'allowImportingTsExtensions' is enabled.";

    fn diagnostic(source: &str, specifier: &str) -> LspDiagnostic {
        let start = source.find(specifier).unwrap() as u32;
        LspDiagnostic {
            range: LspRange {
                start: LspPosition {
                    line: 0,
                    character: start,
                },
                end: LspPosition {
                    line: 0,
                    character: start + specifier.len() as u32,
                },
            },
            severity: Some(1),
            code: Some(serde_json::json!(5097)),
            source: Some("ts".into()),
            message: MESSAGE.into(),
            related_information: None,
        }
    }

    #[test]
    fn only_component_checks_name_a_missing_prop() {
        let message = "Argument of type '{}' is not assignable to parameter of type '{ size: number; } & { tone?: string; }'.\n  Property 'size' is missing in type '{}' but required in type '{ size: number; }'.";
        let source = "declare function request(options: { size: number } & { tone?: string }): void;\ndeclare function Card(props: { size: number } & { tone?: string }): any;\nrequest({});\nexport const view = <Card />;\n";
        let projection = generate_jsx_virtual_ts(source, JsxLang::Tsx).unwrap();
        let reported = |call: &str| {
            let start = projection.code.find(call).unwrap() + call.len();
            let position = |offset| {
                let (line, character) = source_offset_to_position(&projection.code, offset);
                LspPosition { line, character }
            };
            let diagnostic = LspDiagnostic {
                range: LspRange {
                    start: position(start),
                    end: position(start + "{}".len()),
                },
                severity: Some(1),
                code: Some(serde_json::json!(2345)),
                source: Some("ts".into()),
                message: message.into(),
                related_information: None,
            };
            authored_message(&projection, &diagnostic, source)
        };
        assert_eq!(
            reported("__vize_jsx_component__(Card)("),
            "Missing required prop `size`."
        );
        assert_eq!(reported("\nrequest("), message);
    }

    #[test]
    fn vue_listener_names_do_not_make_source_unparsed() {
        let source = "const view = <Steps onUpdate:current-step-index={h} />;";
        assert!(!is_unparsed(source, "/App.tsx"));
        assert!(is_unparsed("const view = <p>text</p;", "/App.tsx"));
    }

    #[test]
    fn recoverable_errors_do_not_make_source_unparsed() {
        for source in [
            "const target = new.target;\nconst view = <p>text</p>;",
            "const size = label.;\nconst view = <p>text</p>;",
            "const target = new.target;",
        ] {
            let allocator = vize_shared_lib::Allocator::new();
            let parsed = parse_module(allocator.as_oxc(), source, JsxLang::Tsx);
            assert!(parsed.has_errors(), "{source}");
            assert!(!is_unparsed(source, "/App.tsx"), "{source}");
        }
    }

    #[test]
    fn jsx_diagnostics_drop_only_generated_vue_typescript_routes() {
        let generated = "import Counter from './Counter.vue.ts';\n";
        assert!(is_generated_project_import_extension(
            generated,
            &diagnostic(generated, "'./Counter.vue.ts'")
        ));

        let authored = "import value from './value.ts';\n";
        assert!(!is_generated_project_import_extension(
            authored,
            &diagnostic(authored, "'./value.ts'")
        ));
    }

    #[test]
    fn jsx_diagnostics_drop_typescript_extensions_added_to_authored_imports() {
        let generated = "import { account } from '/virtual/workspace/model.ts';\n";
        let authored = "import { account } from \"./model\";\n";
        let generated_diagnostic = diagnostic(generated, "'/virtual/workspace/model.ts'");
        let start = authored.find("\"./model\"").unwrap() as u32;
        let end = start + "\"./model\"".len() as u32;
        assert!(is_rewritten_project_import_extension(
            generated,
            authored,
            &generated_diagnostic,
            (0, 0, start, end),
        ));

        let explicit = "import { account } from \"./model.ts\";\n";
        let explicit_end = start + "\"./model.ts\"".len() as u32;
        assert!(!is_rewritten_project_import_extension(
            generated,
            explicit,
            &generated_diagnostic,
            (0, 0, start, explicit_end),
        ));
    }
}
