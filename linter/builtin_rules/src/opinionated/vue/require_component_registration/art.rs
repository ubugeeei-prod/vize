//! Art registration from the genuine shared descriptor/script summary.

use vize_linter_rule::context::LintContext;
use vize_semantic::{Croquis, ScopeKind};
use vize_shared_lib::{SourceRoot, String, ToCompactString};

pub(super) fn is_context(context: &LintContext<'_>) -> bool {
    context.filename.ends_with(".art.vue")
        && context.sfc_descriptor().is_some_and(|descriptor| {
            descriptor
                .custom_blocks
                .iter()
                .any(|block| block.block_type == "art")
        })
}

pub(super) fn analysis<'a>(context: &'a LintContext<'_>) -> Option<&'a Croquis> {
    if is_context(context) {
        context.art_script_analysis
    } else {
        context.analysis()
    }
}

pub(super) fn setup_bindings(context: &LintContext<'_>) -> Option<Vec<String>> {
    let analysis = analysis(context).filter(|_| is_context(context))?;
    Some(
        analysis
            .scopes
            .iter()
            .filter(|scope| scope.kind == ScopeKind::ScriptSetup)
            // Top-level declarations live in binding metadata, not scope bindings.
            // Merged plain-script values must not become setup-local components.
            .flat_map(|scope| {
                analysis.bindings.iter().filter(|(name, _)| {
                    analysis
                        .binding_spans
                        .get(*name)
                        .is_some_and(|&(start, end)| {
                            scope.span.start <= start && end <= scope.span.end
                        })
                })
            })
            .map(|(name, _)| name.to_compact_string())
            .collect(),
    )
}

pub(super) fn is_target(context: &LintContext<'_>, tag: &str) -> bool {
    if !is_context(context) {
        return false;
    }
    if let Some(art) = analysis(context).and_then(|analysis| analysis.macros.define_art()) {
        return super::component_name_matches(tag, art.component_name.as_str());
    }
    let Some(descriptor) = context.sfc_descriptor().filter(|_| is_context(context)) else {
        return false;
    };
    let Some(fragment) = SourceRoot::new(descriptor.source.as_ref())
        .ok()
        .and_then(|root| root.whole_block().span_of(context.source))
    else {
        return false;
    };
    let Some(component) = descriptor
        .custom_blocks
        .iter()
        .find(|block| {
            block.block_type == "art"
                && block.loc.start <= fragment.start as usize
                && fragment.end as usize <= block.loc.end
        })
        .and_then(|block| block.attrs.get("component"))
    else {
        return false;
    };
    let without_query = component.split(['?', '#']).next().unwrap_or(component);
    let basename = without_query
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(without_query);
    let stem = basename.rsplit_once('.').map_or(basename, |(stem, _)| stem);
    let binding = vize_semantic::naming::to_pascal_case(stem);
    super::component_name_matches(tag, binding.as_str())
}
