//! Rewrite only free writes to the newly admitted readonly setup captures.
//! The typed event body remains the single diagnostic owner; the RHS is not
//! duplicated and ordinary reads still use the narrowed shadow variable.

use super::spread_reserved_props::{BindingRewrite, SpreadRewriteSegment};
use crate::virtual_ts::template_binding_access::TemplateBindingAccess;
use oxc_allocator::Allocator;
use oxc_ast::AstKind;
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::SourceType;
use std::ops::Range;
use vize_carton::{String, append, cstr};

struct WriteTarget {
    range: Range<usize>,
    name: String,
    shorthand: bool,
}

fn collect(source: &str, access: &TemplateBindingAccess<'_>) -> Option<Vec<WriteTarget>> {
    if !access.setup_ref_captures.iter().any(|name| {
        access.readonly_write_capture(name)
            && (source.contains(name.as_str()) || source.contains("\\u"))
    }) {
        return None;
    }
    let allocator = Allocator::default();
    let wrapped = cstr!("({source}\n)");
    let expression = Parser::new(&allocator, &wrapped, SourceType::tsx()).parse();
    let is_wrapped = !expression.panicked && expression.diagnostics.is_empty();
    let parsed = if is_wrapped {
        expression
    } else {
        Parser::new(&allocator, source, SourceType::tsx()).parse()
    };
    if parsed.panicked || !parsed.diagnostics.is_empty() {
        return None;
    }
    let built = SemanticBuilder::new()
        .with_check_syntax_error(true)
        .with_build_nodes(true)
        .build(&parsed.program);
    let semantic = &built.semantic;
    let scoping = semantic.scoping();
    if !built.diagnostics.is_empty()
        || scoping
            .scope_descendants_from_root()
            .any(|scope| scoping.scope_flags(scope).contains_direct_eval())
    {
        return None;
    }
    let mut targets = Vec::new();
    for id in scoping.root_unresolved_references_ids().flatten() {
        let reference = scoping.get_reference(id);
        if !reference.flags().is_write() {
            continue;
        }
        let name = semantic.reference_name(reference);
        if !access.readonly_write_capture(name) {
            continue;
        }
        let span = semantic.reference_span(reference);
        let start = span.start.checked_sub(u32::from(is_wrapped))? as usize;
        let end = span.end.checked_sub(u32::from(is_wrapped))? as usize;
        // Escaped spellings are not resolved as setup names by vue-tsc.
        // Retain the existing owner instead of introducing a new diagnostic.
        if source.get(start..end)? != name {
            continue;
        }
        let shorthand = matches!(
            semantic.nodes().parent_kind(reference.node_id()),
            AstKind::AssignmentTargetPropertyIdentifier(_)
        );
        targets.push(WriteTarget {
            range: start..end,
            name: name.into(),
            shorthand,
        });
    }
    targets.sort_unstable_by_key(|target| target.range.start);
    (!targets.is_empty()).then_some(targets)
}

pub(crate) fn rewrite_readonly_event(
    source: &str,
    access: &TemplateBindingAccess<'_>,
) -> Option<BindingRewrite> {
    if !access
        .setup_ref_captures
        .iter()
        .any(|name| source.contains(name.as_str()) && access.readonly_write_capture(name))
    {
        return None;
    }
    let reserved = if access.has_instance_globals()
        && (access.has_authored_instance_calls() || source.contains('$'))
    {
        super::instance_rewrite::rewrite(source, access).map(|rewrite| BindingRewrite {
            code: rewrite.code.clone(),
            segments: rewrite
                .segments
                .iter()
                .map(|row| SpreadRewriteSegment {
                    generated: row.generated.clone(),
                    source: row.source.clone(),
                })
                .collect(),
            diagnostic_prefixes: rewrite
                .diagnostic_prefixes
                .iter()
                .map(|row| SpreadRewriteSegment {
                    generated: row.generated.clone(),
                    source: row.source.clone(),
                })
                .collect(),
        })
    } else {
        super::reserved_props::rewrite_reserved_with_segments(source, access)
    };
    let input = reserved
        .as_ref()
        .map_or(source, |rewrite| rewrite.code.as_str());
    let targets = collect(input, access)?;
    let mut result = BindingRewrite {
        code: String::default(),
        segments: Vec::new(),
        diagnostic_prefixes: Vec::new(),
    };
    let mut cursor = 0;
    let readonly = crate::virtual_ts::generated_names::lib("Readonly");
    for target in targets {
        copy(input, cursor..target.range.start, &mut result)?;
        if target.shorthand {
            copy(input, target.range.clone(), &mut result)?;
            result.code.push_str(": ");
        }
        let name = target.name.as_str();
        append!(
            result.code,
            "(undefined as unknown as (__R_{name} extends {readonly}<import(\"vue\").Ref<unknown>> ? __R_{name} : {{ value: typeof "
        );
        // The typeof read provides an actual navigation anchor; the synthetic
        // value property is diagnostic-only and must not own symbol identity.
        copy(input, target.range.clone(), &mut result)?;
        result.code.push_str(" })).");
        let start = result.code.len();
        result.code.push_str("value");
        result.diagnostic_prefixes.push(SpreadRewriteSegment {
            generated: start..result.code.len(),
            source: target.range.clone(),
        });
        cursor = target.range.end;
    }
    copy(input, cursor..input.len(), &mut result)?;
    if let Some(reserved) = reserved {
        result.diagnostic_prefixes = super::instance_rewrite::compose_diagnostic_prefixes(
            &reserved.segments,
            &reserved.diagnostic_prefixes,
            &result.segments,
            &result.diagnostic_prefixes,
        );
        result.segments = super::instance_rewrite::compose(&reserved.segments, &result.segments);
    }
    Some(result)
}

fn copy(source: &str, range: Range<usize>, result: &mut BindingRewrite) -> Option<()> {
    if range.is_empty() {
        return Some(());
    }
    let start = result.code.len();
    result.code.push_str(source.get(range.clone())?);
    result.segments.push(SpreadRewriteSegment {
        generated: start..result.code.len(),
        source: range,
    });
    Some(())
}
