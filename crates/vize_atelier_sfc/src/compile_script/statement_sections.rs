//! AST-based top-level statement extraction for script setup compilation.
//!
//! This keeps imports, TypeScript declarations, and setup code separated using
//! precise OXC statement spans instead of line-based heuristics.

use oxc_allocator::Allocator;
use oxc_ast::ast::{Declaration, ExportNamedDeclaration, Expression, Program, Statement};
use oxc_span::{GetSpan, SourceType};

use super::macros::is_runtime_erased_macro;
use vize_carton::{FxHashSet, String, ToCompactString};
use vize_l2::framework::vue::is_builtin_macro;

use super::runtime_bindings::collect_runtime_bindings;
use crate::module_map::Runs;
use crate::script::is_static_enum;
mod props_destructure;

/// Section ordinary props destructures with the same retained Program and maps
/// as the reactive path. Standalone callers parse where sectioning always did.
pub(crate) fn extract_nonreactive_props_sections(
    content: &str,
    is_ts: bool,
    program: Option<&Program<'_>>,
    preserve_runtime_erased_macros: bool,
    trace: Option<&mut SectionTrace>,
) -> Option<(Vec<String>, Vec<String>, Vec<String>)> {
    if let Some(program) = program {
        return extract_sections::<false>(
            program,
            content,
            is_ts,
            preserve_runtime_erased_macros,
            trace,
        );
    }
    let arena = Allocator::default();
    let parsed = crate::script::parse_script_text(&arena, content, SourceType::ts());
    if parsed.panicked {
        return None;
    }
    extract_sections::<false>(
        &parsed.program,
        content,
        is_ts,
        preserve_runtime_erased_macros,
        trace,
    )
}

/// Where each extracted section came from, in `content` offsets (Davinci P3-9).
#[derive(Debug, Default)]
pub(crate) struct SectionTrace {
    /// The provenance of each setup line, parallel to the setup lines.
    pub(crate) setup_lines: Vec<Runs>,
    /// The provenance of each user import's text, and the offset of the
    /// import statement it came from, parallel to the imports.
    pub(crate) imports: Vec<(Runs, usize)>,
    /// The provenance of each preserved declaration, parallel to them.
    pub(crate) ts_declarations: Vec<Runs>,
    /// The `start..end` of every macro statement the sections drop.
    pub(crate) macros: Vec<(usize, usize)>,
}

enum StatementBucket {
    Import,
    TypeDeclaration,
    HoistedRuntime,
    Macro,
    Setup,
}

pub(crate) fn extract_script_sections(
    content: &str,
    is_ts: bool,
) -> Option<(Vec<String>, Vec<String>, Vec<String>)> {
    let allocator = Allocator::default();
    let source_type = SourceType::from_path("script.ts").unwrap_or_default();
    let ret = crate::script::parse_script_text(&allocator, content, source_type);

    if ret.panicked {
        return None;
    }

    extract_script_sections_from_program(&ret.program, content, is_ts)
}

/// Parse-free core of [`extract_script_sections`] for callers that already
/// hold an oxc `Program` for `content` (the SFC compiler's parse-once
/// pipeline). `content` must be the exact text the program was parsed from.
pub(crate) fn extract_script_sections_from_program(
    program: &Program<'_>,
    content: &str,
    is_ts: bool,
) -> Option<(Vec<String>, Vec<String>, Vec<String>)> {
    extract_script_sections_from_program_with_options(program, content, is_ts, false)
}

pub(crate) fn extract_script_sections_from_program_with_options(
    program: &Program<'_>,
    content: &str,
    is_ts: bool,
    preserve_runtime_erased_macros: bool,
) -> Option<(Vec<String>, Vec<String>, Vec<String>)> {
    extract_sections::<true>(
        program,
        content,
        is_ts,
        preserve_runtime_erased_macros,
        None,
    )
}

/// [`extract_script_sections_from_program_with_options`] that also records
/// where every section came from. The sections are byte-identical to the
/// untraced call's.
pub(crate) fn extract_script_sections_traced(
    program: &Program<'_>,
    content: &str,
    is_ts: bool,
    preserve_runtime_erased_macros: bool,
    trace: &mut SectionTrace,
) -> Option<(Vec<String>, Vec<String>, Vec<String>)> {
    extract_sections::<true>(
        program,
        content,
        is_ts,
        preserve_runtime_erased_macros,
        Some(trace),
    )
}

fn extract_sections<const REACTIVE_PROPS_DESTRUCTURE: bool>(
    program: &Program<'_>,
    content: &str,
    is_ts: bool,
    preserve_runtime_erased_macros: bool,
    mut trace: Option<&mut SectionTrace>,
) -> Option<(Vec<String>, Vec<String>, Vec<String>)> {
    let mut user_imports = Vec::new();
    let mut setup_lines = Vec::new();
    let mut ts_declarations = Vec::new();

    let mut prev_end = 0usize;
    let mut pending_gap = String::default();
    // The gap accumulates across dropped macro statements, so it is not one
    // contiguous slice of `content`; its provenance is kept beside it.
    let mut pending_gap_runs = Runs::default();
    let runtime_bindings = collect_runtime_bindings(program.body.iter());

    for stmt in program.body.iter() {
        let span = stmt.span();
        let start = span.start as usize;
        let end = span.end as usize;

        let (Some(gap), Some(slice)) = (content.get(prev_end..start), content.get(start..end))
        else {
            return None;
        };

        pending_gap_runs.copy(pending_gap.len(), prev_end, start - prev_end);
        pending_gap.push_str(gap);

        let retained_props = if REACTIVE_PROPS_DESTRUCTURE {
            None
        } else {
            props_destructure::declaration(
                stmt,
                content,
                &runtime_bindings,
                preserve_runtime_erased_macros,
            )
        };
        let bucket = if retained_props.is_some() {
            StatementBucket::Setup
        } else {
            classify_statement(
                stmt,
                slice,
                &runtime_bindings,
                preserve_runtime_erased_macros,
            )
        };
        if matches!(bucket, StatementBucket::Macro) {
            if let Some(trace) = trace.as_deref_mut() {
                trace.macros.push((start, end));
            }
            prev_end = end;
            continue;
        }
        let mut segment = std::mem::take(&mut pending_gap);
        let mut segment_runs = std::mem::take(&mut pending_gap_runs);
        if let Some((text, runs)) = retained_props {
            segment_runs.append(segment.len(), &runs);
            segment.push_str(&text);
        } else {
            segment_runs.copy(segment.len(), start, slice.len());
            segment.push_str(slice);
        }
        match bucket {
            StatementBucket::Import => {
                user_imports.push(normalize_statement_segment(&segment));
                if let Some(trace) = trace.as_deref_mut() {
                    let runs = preserved_segment_runs(&segment, &segment_runs);
                    trace.imports.push((runs, start));
                }
            }
            StatementBucket::TypeDeclaration | StatementBucket::HoistedRuntime => {
                if is_ts || matches!(bucket, StatementBucket::HoistedRuntime) {
                    ts_declarations.push(normalize_preserved_segment(&segment));
                    if let Some(trace) = trace.as_deref_mut() {
                        let runs = preserved_segment_runs(&segment, &segment_runs);
                        trace.ts_declarations.push(runs);
                    }
                }
            }
            StatementBucket::Setup => {
                push_non_empty_lines(&mut setup_lines, &segment);
                if let Some(trace) = trace.as_deref_mut() {
                    trace_non_empty_lines(&mut trace.setup_lines, &segment, &segment_runs);
                }
            }
            // Macro statements were skipped before the segment was taken.
            StatementBucket::Macro => {}
        }

        prev_end = end;
    }

    pending_gap_runs.copy(pending_gap.len(), prev_end, content.len() - prev_end);
    pending_gap.push_str(content.get(prev_end..).unwrap_or_default());
    if !pending_gap.trim().is_empty() {
        push_non_empty_lines(&mut setup_lines, &pending_gap);
        if let Some(trace) = trace {
            trace_non_empty_lines(&mut trace.setup_lines, &pending_gap, &pending_gap_runs);
        }
    }

    Some((user_imports, setup_lines, ts_declarations))
}

fn classify_statement(
    stmt: &Statement<'_>,
    slice: &str,
    runtime_bindings: &FxHashSet<String>,
    preserve_runtime_erased_macros: bool,
) -> StatementBucket {
    let trimmed = slice.trim_start();

    if trimmed.starts_with("declare ") {
        return StatementBucket::TypeDeclaration;
    }

    match stmt {
        Statement::ImportDeclaration(_) => StatementBucket::Import,
        Statement::TSInterfaceDeclaration(_) | Statement::TSTypeAliasDeclaration(_) => {
            StatementBucket::TypeDeclaration
        }
        Statement::TSEnumDeclaration(declaration) if is_static_enum(declaration) => {
            StatementBucket::HoistedRuntime
        }
        Statement::ExportNamedDeclaration(export_decl) => {
            if is_type_only_export(export_decl) {
                StatementBucket::TypeDeclaration
            } else {
                StatementBucket::Setup
            }
        }
        Statement::ExportAllDeclaration(export) if export.export_kind.is_type() => {
            StatementBucket::TypeDeclaration
        }
        Statement::ExpressionStatement(expr_stmt) => {
            if unwrap_call_expression(&expr_stmt.expression).is_some_and(|call| {
                is_macro_call(call, runtime_bindings, preserve_runtime_erased_macros)
            }) {
                StatementBucket::Macro
            } else {
                StatementBucket::Setup
            }
        }
        Statement::VariableDeclaration(var_decl) => {
            if var_decl.declarations.iter().any(|decl| {
                decl.init
                    .as_ref()
                    .and_then(unwrap_call_expression)
                    .is_some_and(|call| {
                        is_macro_call(call, runtime_bindings, preserve_runtime_erased_macros)
                    })
            }) {
                StatementBucket::Macro
            } else {
                StatementBucket::Setup
            }
        }
        _ => StatementBucket::Setup,
    }
}

/// Share the setup admission and pre-wrapper erasure decision. Ambient
/// declarations carry no runtime value; ordinary enums and namespaces do.
pub(crate) fn is_type_only_export(export: &ExportNamedDeclaration<'_>) -> bool {
    if export.export_kind.is_type() {
        return true;
    }
    match &export.declaration {
        Some(Declaration::TSTypeAliasDeclaration(_) | Declaration::TSInterfaceDeclaration(_)) => {
            true
        }
        Some(Declaration::VariableDeclaration(value)) => value.declare,
        Some(Declaration::FunctionDeclaration(value)) => value.declare,
        Some(Declaration::ClassDeclaration(value)) => value.declare,
        Some(Declaration::TSEnumDeclaration(value)) => value.declare,
        Some(Declaration::TSModuleDeclaration(value)) => value.declare,
        Some(_) => false,
        None => {
            !export.specifiers.is_empty()
                && export
                    .specifiers
                    .iter()
                    .all(|value| value.export_kind.is_type())
        }
    }
}

fn unwrap_call_expression<'a, 's>(
    expr: &'s Expression<'a>,
) -> Option<&'s oxc_ast::ast::CallExpression<'a>> {
    match expr.get_inner_expression() {
        Expression::CallExpression(call) => Some(call),
        _ => None,
    }
}

fn is_macro_call(
    call: &oxc_ast::ast::CallExpression<'_>,
    runtime_bindings: &FxHashSet<String>,
    preserve_runtime_erased_macros: bool,
) -> bool {
    match &call.callee {
        Expression::Identifier(id) => {
            let name = id.name.as_str();
            is_builtin_macro(name)
                || (!preserve_runtime_erased_macros
                    && is_runtime_erased_macro(name)
                    && !runtime_bindings.contains(name))
        }
        _ => false,
    }
}

fn normalize_statement_segment(segment: &str) -> String {
    let trimmed = normalize_preserved_segment(segment);
    let mut normalized = trimmed;
    normalized.push('\n');
    normalized
}

fn normalize_preserved_segment(segment: &str) -> String {
    segment
        .trim_start_matches(['\n', '\r'])
        .trim_end_matches(['\n', '\r'])
        .to_compact_string()
}

fn push_non_empty_lines(lines: &mut Vec<String>, segment: &str) {
    for line in segment.lines() {
        if !line.trim().is_empty() {
            lines.push(line.to_compact_string());
        }
    }
}

/// The provenance of [`normalize_preserved_segment`]'s result (the newline
/// [`normalize_statement_segment`] appends is not a copy).
fn preserved_segment_runs(segment: &str, runs: &Runs) -> Runs {
    let lead = segment.len() - segment.trim_start_matches(['\n', '\r']).len();
    let kept = segment
        .get(lead..)
        .unwrap_or_default()
        .trim_end_matches(['\n', '\r'])
        .len();
    runs.slice(lead, kept)
}

/// The provenance of each line [`push_non_empty_lines`] keeps, in order.
fn trace_non_empty_lines(lines: &mut Vec<Runs>, segment: &str, runs: &Runs) {
    for line in segment.lines() {
        if !line.trim().is_empty() {
            let offset = line.as_ptr() as usize - segment.as_ptr() as usize;
            lines.push(runs.slice(offset, line.len()));
        }
    }
}

#[cfg(test)]
mod tests;
