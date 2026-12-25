//! TypeScript transformation utilities.
//!
//! This module handles transforming TypeScript code to JavaScript using OXC.

use oxc_allocator::Allocator;
use oxc_codegen::{Codegen, CodegenOptions, IndentChar};
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::{GetSpan, SourceType};
use oxc_transformer::{JsxOptions, JsxRuntime, TransformOptions, Transformer, TypeScriptOptions};
use vize_carton::{String, ToCompactString, profile};

use crate::module_map::{Runs, reprint_points};

/// Transform TypeScript code to JavaScript using OXC
pub fn transform_typescript_to_js(code: &str) -> String {
    transform_script_to_js(code, SourceType::ts())
}

/// [`transform_typescript_to_js`] for a script authored in `source_type`'s
/// grammar. A `lang="tsx"` script is read as TSX from the start, so its JSX
/// is never taken for TypeScript syntax.
pub(crate) fn transform_script_to_js(code: &str, source_type: SourceType) -> String {
    strip_typescript(code, source_type, false).0
}

/// [`transform_script_to_js`] with the provenance of the JavaScript in
/// `code` (Davinci P3-9): the tokens oxc's codegen re-printed. The
/// JavaScript is byte-identical to the untraced call's.
pub(crate) fn transform_script_to_js_traced(code: &str, source_type: SourceType) -> (String, Runs) {
    let (js, runs) = strip_typescript(code, source_type, true);
    (js, runs.unwrap_or_else(|| Runs::identity(code.len())))
}

/// Transform TSX to JavaScript through JSX's automatic runtime, stripping
/// TypeScript types in the same pass. `import_source` names the package whose
/// `jsx-runtime` submodule the caller arranges to resolve. The package must
/// also expose a compatible `createElement` at its root: the automatic runtime
/// falls back to that import when an explicit key follows a spread prop.
/// Leading file-level JSX pragmas cannot override this caller-selected
/// runtime.
pub fn transform_tsx_to_automatic_js(code: &str, import_source: &str) -> String {
    let jsx = JsxOptions {
        runtime: JsxRuntime::Automatic,
        import_source: Some(import_source.into()),
        throw_if_namespace: false,
        ..JsxOptions::default()
    };
    strip_typescript_with_jsx(code, SourceType::tsx().with_module(true), false, Some(jsx)).0
}

/// Print `program` as JavaScript indented by two spaces, plus the printed
/// text's provenance in `source` when `trace` asks for it.
///
/// oxc indents with the spaces itself. Every tab the output holds is then
/// authored: inside a string, template or regular expression literal, or a
/// comment, whose bytes stay as written.
pub(super) fn print_javascript(
    program: &oxc_ast::ast::Program<'_>,
    source: &str,
    trace: bool,
) -> (String, Option<Runs>) {
    let mut options = CodegenOptions {
        indent_char: IndentChar::Space,
        indent_width: 2,
        ..CodegenOptions::default()
    };
    if !trace {
        let code = Codegen::new().with_options(options).build(program).code;
        return (code.into(), None);
    }
    options.source_map_path = Some(std::path::PathBuf::from("module.ts"));
    let printed = Codegen::new().with_options(options).build(program);
    let runs = printed
        .map
        .map(|map| reprint_points(&map, &printed.code, source));
    (printed.code.into(), Some(runs.unwrap_or_default()))
}

/// The JavaScript for `code`, read in the `source_type` grammar, and, when
/// `trace` is set and the code was re-printed, its provenance in `code`.
/// `None` provenance means `code` came back unchanged.
fn strip_typescript(code: &str, source_type: SourceType, trace: bool) -> (String, Option<Runs>) {
    strip_typescript_with_jsx(code, source_type, trace, None)
}

fn strip_typescript_with_jsx(
    code: &str,
    source_type: SourceType,
    trace: bool,
    jsx_override: Option<JsxOptions>,
) -> (String, Option<Runs>) {
    let allocator = Allocator::default();
    // `lang="tsx"` output keeps its JSX for the bundler's JSX plugin.
    let parse_result = profile!(
        "atelier.script.ts.parse",
        crate::script::parse_script_block(&allocator, code, source_type)
    );
    let has_explicit_jsx = jsx_override.is_some();
    let jsx = jsx_override.unwrap_or_else(|| {
        if parse_result.program.source_type.is_jsx() {
            JsxOptions::disable()
        } else {
            JsxOptions::default()
        }
    });

    if !parse_result.diagnostics.is_empty() {
        // If parsing fails, return original code
        return (code.to_compact_string(), None);
    }

    let mut program = parse_result.program;

    // Run semantic analysis to get symbols and scopes
    // `with_enum_eval(true)`: OXC 0.142's TypeScript enum transform panics unless
    // the `Scoping` it is handed carries evaluated enum member values.
    let semantic_ret = profile!(
        "atelier.script.ts.semantic",
        SemanticBuilder::new()
            .with_excess_capacity(2.0)
            .with_enum_eval(true)
            .build(&program)
    );

    if !semantic_ret.diagnostics.is_empty() {
        // If semantic analysis fails, return original code
        return (code.to_compact_string(), None);
    }

    let scoping = semantic_ret.semantic.into_scoping();

    // Transform TypeScript to JavaScript
    // Strip all TypeScript syntax including type parameters (generics)
    let transform_options = TransformOptions {
        typescript: TypeScriptOptions {
            only_remove_type_imports: false,
            ..Default::default()
        },
        jsx,
        ..Default::default()
    };
    let pragma_scan_source = if has_explicit_jsx {
        source_without_leading_jsx_pragmas(&allocator, &program)
    } else {
        None
    };
    let original_source_text = program.source_text;
    if let Some(scan_source) = pragma_scan_source {
        program.source_text = scan_source;
    }
    let ret = profile!(
        "atelier.script.ts.transform",
        Transformer::new(&allocator, std::path::Path::new(""), &transform_options)
            .build_with_scoping(scoping, &mut program)
    );
    program.source_text = original_source_text;

    if !ret.diagnostics.is_empty() {
        // If transformation fails, return original code
        return (code.to_compact_string(), None);
    }

    // Generate JavaScript code, indented by two spaces
    profile!(
        "atelier.script.ts.codegen",
        print_javascript(&program, code, trace)
    )
}

/// Return a copy of the source in which leading comments containing `@jsx`
/// are blanked out. The copy has exactly the same byte length and newline
/// positions as the original, so every AST span still reads the same source
/// text outside those comments. Oxc scans leading comments for file-level JSX
/// pragmas before transforming; giving it this copy keeps those pragmas from
/// replacing the caller's explicitly selected runtime. The AST itself keeps
/// the original comments, and the original source text is restored before
/// code generation, so comments are printed normally.
fn source_without_leading_jsx_pragmas<'a>(
    allocator: &'a Allocator,
    program: &oxc_ast::ast::Program<'a>,
) -> Option<&'a str> {
    let first_statement = program.body.first()?;
    let first_statement_start = first_statement.span().start;
    let pragma_spans = program
        .comments
        .iter()
        .take_while(|comment| comment.span.start < first_statement_start)
        .filter(|comment| {
            comment
                .content_span()
                .source_text(program.source_text)
                .contains("@jsx")
        })
        .map(|comment| comment.span)
        .collect::<std::vec::Vec<_>>();
    if pragma_spans.is_empty() {
        return None;
    }

    let mut scan_source = program.source_text.as_bytes().to_vec();
    for span in pragma_spans {
        let start = usize::try_from(span.start).ok()?;
        let end = usize::try_from(span.end).ok()?;
        let comment_bytes = scan_source.get_mut(start..end)?;
        for byte in comment_bytes {
            if !matches!(*byte, b'\n' | b'\r') {
                *byte = b' ';
            }
        }
    }
    let scan_source = std::str::from_utf8(&scan_source).ok()?;
    Some(allocator.alloc_str(scan_source))
}

/// Report whether `code` already parses as plain ECMAScript.
///
/// This is a parse-only check (no semantic pass, no codegen): the emitter uses
/// it to skip a re-print of output that is already JavaScript. `SourceType::mjs`
/// is the shape the emitter produces — ESM, no JSX, no TypeScript — so any
/// leftover TypeScript syntax surfaces as a parse error and the caller falls
/// back to the full strip.
pub fn is_plain_javascript(code: &str) -> bool {
    let allocator = Allocator::default();
    let parser = Parser::new(&allocator, code, SourceType::mjs());
    profile!("atelier.script.js.probe", parser.parse())
        .diagnostics
        .is_empty()
}

/// Strip TypeScript for the emitter's output guarantee, tolerating semantic
/// diagnostics.
///
/// [`transform_typescript_to_js`] bails whenever `SemanticBuilder` reports
/// anything, which is the right call while compiling a script (a redeclaration
/// there means the pipeline misread the source). It is the wrong call here:
/// this runs on already-generated module code, and the JavaScript-side pass it
/// replaces — Vite's `transformWithOxc` — never ran a semantic check at all.
/// Bailing would hand TypeScript to the bundler over a diagnostic that a
/// syntax-only strip does not care about.
///
/// Returns `None` when the code does not parse as TypeScript, in which case
/// there is nothing this can do and the caller keeps the original.
pub(crate) fn strip_typescript_for_emitter(code: &str) -> Option<String> {
    strip_typescript_for_emitter_traced(code, false).map(|(js, _)| js)
}

/// [`strip_typescript_for_emitter`] with, when `trace` is set, the printed
/// JavaScript's token provenance in `code` (Davinci P3-9 source maps).
pub(crate) fn strip_typescript_for_emitter_traced(
    code: &str,
    trace: bool,
) -> Option<(String, Option<Runs>)> {
    let allocator = Allocator::default();
    let parse_result = Parser::new(&allocator, code, SourceType::ts()).parse();
    if !parse_result.diagnostics.is_empty() {
        return None;
    }

    let mut program = parse_result.program;
    // See `transform_typescript_to_js` for why `with_enum_eval` is required.
    let scoping = SemanticBuilder::new()
        .with_excess_capacity(2.0)
        .with_enum_eval(true)
        .build(&program)
        .semantic
        .into_scoping();

    let transform_options = TransformOptions {
        typescript: TypeScriptOptions {
            only_remove_type_imports: false,
            ..Default::default()
        },
        ..Default::default()
    };
    let ret = Transformer::new(&allocator, std::path::Path::new(""), &transform_options)
        .build_with_scoping(scoping, &mut program);
    if !ret.diagnostics.is_empty() {
        return None;
    }

    Some(print_javascript(&program, code, trace))
}

/// Guarantee that emitted module code contains no TypeScript syntax.
///
/// The overwhelming majority of emitter output is already plain JavaScript
/// (the script pipeline strips TypeScript while compiling), so the owned
/// `code` is handed straight back without a copy. Only the residue — most
/// notably `<script lang="uts">`, a lang `is_ts_lang` does not recognise — pays
/// for the strip.
///
/// Output that parses as neither JavaScript nor TypeScript (`lang="jsx"`,
/// `lang="tsx"`, `lang="coffee"`) is returned unchanged for the bundler to deal
/// with, exactly as the emitter produced it.
pub fn ensure_javascript_output(code: String) -> String {
    if is_plain_javascript(&code) {
        return code;
    }
    strip_typescript_for_emitter(&code).unwrap_or(code)
}
