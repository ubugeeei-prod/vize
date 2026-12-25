//! `v-slot` scope prop lookup in authored templates.

use vize_semantic::{Analyzer, AnalyzerOptions, ScopeKind};

use super::{TemplateScopeBinding, TemplateScopeBindingKind};
use crate::ide::IdeContext;

pub(super) fn binding_at(ctx: &IdeContext<'_>, word: &str) -> Option<TemplateScopeBinding> {
    if word.is_empty() {
        return None;
    }

    if super::pug::is_pug(ctx) {
        return super::pug::binding_at(ctx, word)
            .filter(|binding| binding.kind == TemplateScopeBindingKind::SlotProp);
    }

    let (content, start) = super::active_template(ctx)?;
    if ctx.offset < start || ctx.offset > start + content.len() {
        return None;
    }

    let cursor = ctx.offset - start;
    let cursor = u32::try_from(cursor).ok()?;
    let allocator = vize_shared_lib::Allocator::new();
    let (ast, _) = vize_parser::parse(&allocator, content);
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    if ctx.state.legacy_vue2_enabled() {
        analyzer = analyzer.with_legacy_vue2();
    }
    analyzer.analyze_template(&ast);
    let summary = analyzer.finish();

    let (name, binding, kind) = summary
        .scopes
        .bindings_visible_at(cursor)
        .into_iter()
        .find(|(name, _, _)| *name == word)?;
    if kind != ScopeKind::VSlot {
        return None;
    }

    let declaration = usize::try_from(binding.declaration_offset).ok()?;
    Some(TemplateScopeBinding {
        name: name.to_string(),
        start: start + declaration,
        end: start + declaration + name.len(),
        kind: TemplateScopeBindingKind::SlotProp,
    })
}
