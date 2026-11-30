//! Rewrite emitted declarations and compose their generated map coordinates.

use super::DECLARATION_HELPERS_FILE;
use super::{declaration_helpers, declaration_maps};
use crate::batch::declaration_path::is_declaration_file;
use crate::batch::{CorsaResult, import_rewriter::ImportRewriter};
use oxc_span::SourceType;

mod arbitrary_extensions;
mod fields;
mod named_fields;
use fields::include_line_whitespace;
use std::path::Path;
use vize_carton::String;

fn internal_field_ranges(program: &oxc_ast::ast::Program<'_>) -> Vec<std::ops::Range<usize>> {
    let mut ranges = fields::internal_field_ranges(program);
    ranges.extend(named_fields::internal_field_ranges(program));
    ranges.sort_by_key(|range| range.start);
    ranges
}

pub(super) fn rewrite_declaration_outputs(out_dir: &Path) -> CorsaResult<()> {
    let rewriter = ImportRewriter::new();
    if !out_dir.exists() {
        return Ok(());
    }

    let mut wrote_vue_declaration = false;
    for entry in walkdir::WalkDir::new(out_dir) {
        let entry = entry?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        if !is_declaration_file(path) {
            continue;
        }

        let is_vue_declaration = name.ends_with(".vue.d.ts");
        let content = std::fs::read_to_string(path)?;
        let (imports, captured, depth) = if is_vue_declaration {
            let depth = path
                .strip_prefix(out_dir)
                .ok()
                .and_then(|relative| relative.parent())
                .map(|parent| parent.components().count())
                .unwrap_or(0);
            let helper = declaration_helpers::module_specifier(depth);
            let (imports, captured) = rewriter.rewrite_vue_declaration_with_capture(
                &content,
                helper.as_str(),
                internal_field_ranges,
            );
            (imports, captured, depth)
        } else {
            (
                rewriter.rewrite_declaration_specifiers(&content, SourceType::ts()),
                Vec::new(),
                0,
            )
        };
        let mut rewritten = imports.code;
        let mut removed = Vec::new();
        let mut prefix_len = 0;
        // Generated `.vue.d.ts` outputs reference the hoisted helper type
        // aliases (`__EmitFn`, `__RuntimePropShape`, ...). Wire each one to
        // the helpers declaration shipped alongside the outputs so consumer
        // programs resolve them without including the virtual mirror.
        if is_vue_declaration {
            wrote_vue_declaration = true;
            removed = captured
                .into_iter()
                .map(|range| {
                    let range = imports.source_map.get_virtual_offset(range.start as u32) as usize
                        ..imports.source_map.get_virtual_offset(range.end as u32) as usize;
                    include_line_whitespace(&rewritten, range)
                })
                .collect();
            rewritten = remove_ranges(&rewritten, &removed);
            let mut reference = declaration_helpers::import_for(&rewritten, depth);
            prefix_len = reference.len();
            reference.push_str(&rewritten);
            rewritten = reference.as_str().into();
        }
        if rewritten.as_str() != content {
            declaration_maps::rewrite_generated_positions(
                path,
                &content,
                &rewritten,
                &imports.source_map,
                &removed,
                prefix_len,
            )?;
            std::fs::write(path, rewritten.as_str())?;
        }
    }

    if wrote_vue_declaration {
        std::fs::write(
            out_dir.join(DECLARATION_HELPERS_FILE),
            declaration_helpers::module(),
        )?;
    }

    arbitrary_extensions::write_vue_resolution_bridges(out_dir)?;
    Ok(())
}

#[cfg(test)]
pub(super) fn strip_internal_vue_declaration_fields(source: &str) -> Option<String> {
    let (_, ranges) =
        ImportRewriter::new().rewrite_declaration_with_capture(source, internal_field_ranges);
    let ranges: Vec<_> = ranges
        .into_iter()
        .map(|range| include_line_whitespace(source, range))
        .collect();
    (!ranges.is_empty()).then(|| remove_ranges(source, &ranges))
}

fn remove_ranges(source: &str, ranges: &[std::ops::Range<usize>]) -> String {
    let mut result = String::default();
    let mut cursor = 0;
    for range in ranges {
        result.push_str(source.get(cursor..range.start).unwrap_or_default());
        cursor = range.end;
    }
    result.push_str(source.get(cursor..).unwrap_or_default());
    result
}
