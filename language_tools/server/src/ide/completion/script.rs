//! Script completion provider.
//!
//! Handles completions within script blocks including Vue Composition API,
//! compiler macros, and import suggestions.
#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_macros,
    reason = "completion items are tower-lsp payloads built from std `String` text"
)]

mod context;
mod lists;
mod member_access;
mod object_literal;
mod reactive_infer;

/// `maestro/script-completion`'s declared fact demand.
struct ScriptCompletion;

impl vize_semantic::facts::AnalysisConsumer for ScriptCompletion {
    const NAME: &'static str = "maestro/script-completion";
    const DEMAND: vize_semantic::facts::Demand = vize_semantic::facts::Demand::NONE
        .with(<vize_semantic::facts::Bindings as vize_semantic::facts::Analysis>::ID);
}

#[cfg(test)]
mod tests;

use tower_lsp::lsp_types::{
    CompletionItem, CompletionItemKind, CompletionItemLabelDetails, Documentation, MarkupContent,
    MarkupKind,
};
use vize_ast::BindingType;
use vize_semantic::ScopeKind;
use vize_semantic::facts::BindingsTable;
use vize_semantic::{Drawer, DrawerOptions};
#[cfg(feature = "native")]
use vize_shared_lib::FxHashMap;

use self::context::{
    is_nested_user_scope, receiver_is_member_chain, scope_kind_short_label,
    script_content_and_offset_for_context,
};
use self::lists::import_completions;
use self::member_access::complete_member_access;
use self::reactive_infer::reactive_completion_info;
use super::items;
use crate::ide::IdeContext;
use crate::ide::cursor_context::CursorContext;

pub(crate) use self::lists::{composition_api_completions, macro_completions};
pub(crate) use self::reactive_infer::infer_reactive_value_type;

/// Exact local completion for a statically declared object literal. This is
/// safe to run before Corsa because the helper rejects spreads, dynamic keys,
/// parser recovery, and a receiver shadowed by a nested scope.
#[cfg(feature = "native")]
pub(crate) fn complete_static_object_member_access(
    ctx: &IdeContext,
    is_setup: bool,
) -> Option<Vec<CompletionItem>> {
    object_literal::complete(ctx, is_setup)
}

/// Extras merged after the checker's answer in script positions — the Vue
/// composition APIs, plus compiler macros in `<script setup>`. After `.` or
/// `?.` only the accessed type's members belong, the list tsserver and Volar
/// show, so member-access positions get none (#3933).
pub(crate) fn script_extras(ctx: &IdeContext, is_setup: bool) -> Vec<CompletionItem> {
    if completes_a_member(&ctx.content, ctx.offset) {
        return Vec::new();
    }
    let mut extras = composition_api_completions();
    if is_setup {
        extras.extend(macro_completions());
    }
    extras
}

/// Merge the checker's script completions with Maestro's Vue extras while
/// keeping one row per authored name. The checker owns the candidate's kind,
/// ranking, insertion behavior, and resolve identity; a built-in duplicate may
/// only fill presentation metadata that the checker omitted.
#[cfg(feature = "native")]
pub(crate) fn merge_checker_completions(
    ctx: &IdeContext,
    is_setup: bool,
    checker_items: Vec<CompletionItem>,
) -> Vec<CompletionItem> {
    let mut items = merge_completion_items(
        checker_items
            .into_iter()
            .chain(script_extras(ctx, is_setup)),
    );
    super::imports::add_vue_import_edits(ctx, is_setup, &mut items);
    items
}

#[cfg(feature = "native")]
fn merge_completion_items(items: impl IntoIterator<Item = CompletionItem>) -> Vec<CompletionItem> {
    let mut retained = Vec::<CompletionItem>::new();
    let mut indices = FxHashMap::<String, usize>::default();

    for item in items {
        if let Some(retained_item) = indices
            .get(&item.label)
            .and_then(|&index| retained.get_mut(index))
        {
            merge_completion_metadata(retained_item, item);
        } else {
            indices.insert(item.label.clone(), retained.len());
            retained.push(item);
        }
    }

    retained
}

#[cfg(feature = "native")]
fn merge_completion_metadata(retained: &mut CompletionItem, duplicate: CompletionItem) {
    if retained
        .detail
        .as_deref()
        .is_none_or(|detail| detail.trim().is_empty())
    {
        retained.detail = duplicate.detail;
    }
    if retained.documentation.is_none() {
        retained.documentation = duplicate.documentation;
    }
    if retained.label_details.is_none() {
        retained.label_details = duplicate.label_details;
    }
    if retained.data.is_none() {
        retained.data = duplicate.data;
    }
}

/// Whether the cursor completes a member name: right after a `.` (the shared
/// detector's shape) or inside the partial identifier following one
/// (`rootContext.fil|`), which `CursorContext` classifies as a plain
/// identifier. The receiver is classified like `complete_script` does, so an
/// in-progress decimal literal (`1.`) is not a member position. The scan is
/// ASCII-conservative — an exotic identifier falls back to including the
/// extras, today's behavior.
pub(super) fn completes_a_member(content: &str, offset: usize) -> bool {
    let clamped = offset.min(content.len());
    let Some(before_cursor) = content.get(..clamped) else {
        return false;
    };
    let prefix_start = before_cursor
        .rfind(|c: char| !(c.is_ascii_alphanumeric() || c == '_' || c == '$'))
        .map_or(0, |index| index + 1);
    let Some(before_dot) = before_cursor
        .get(..prefix_start)
        .and_then(|head| head.trim_end().strip_suffix('.'))
    else {
        return false;
    };
    // `?.` can only be optional chaining, never a numeric literal.
    if before_dot.ends_with('?') {
        return true;
    }
    let receiver_start = before_dot
        .rfind(|c: char| {
            !(c.is_ascii_alphanumeric() || c == '_' || c == '$' || c == '.' || c == ']')
        })
        .map_or(0, |index| index + 1);
    before_dot
        .get(receiver_start..)
        .is_some_and(receiver_is_member_chain)
}

/// Get completions for script context.
pub(crate) fn complete_script(ctx: &IdeContext, is_setup: bool) -> Vec<CompletionItem> {
    if is_setup
        && ctx.uri.path().ends_with(".art.vue")
        && let Some(items) = crate::ide::musea::define_art_source_completions(ctx)
    {
        return items;
    }

    // Route by cursor context so trigger characters get a focused list.
    // Member-access sites either return the ref-`.value` shortcut or fall
    // through to an empty response (Corsa's `complete_with_corsa` path is the
    // source of truth when available). All other shapes fall through to the
    // standard composition-API + bindings list below.
    match CursorContext::detect(&ctx.content, ctx.offset) {
        CursorContext::MemberAccess { receiver, .. } => {
            // The shared detector treats `1.` as member access on `1`. In a
            // script context this is almost always a decimal literal in
            // progress, not a member chain — fall through to the standard
            // completion list so the user keeps seeing Composition-API items.
            if !receiver_is_member_chain(receiver) {
                // continue to standard list
            } else if let Some(items) = complete_member_access(ctx, is_setup)
                && !items.is_empty()
            {
                return items;
            } else {
                return Vec::new();
            }
        }
        CursorContext::HtmlComment => {
            // Inside a script block this should not normally fire, but the
            // detector is shared. Fall through to identifier behavior.
        }
        CursorContext::Other | CursorContext::Identifier { .. } => {}
    }

    let mut items_vec = Vec::new();

    // Composition API candidates carry their authored import edits.
    let mut extras = script_extras(ctx, is_setup);
    super::imports::add_vue_import_edits(ctx, is_setup, &mut extras);
    items_vec.extend(extras);

    // Add common imports
    items_vec.extend(import_completions());

    // Use vize_semantic for accurate bindings in script
    if let Some((script_content, script_offset)) =
        script_content_and_offset_for_context(ctx, is_setup)
    {
        let mut analyzer = Drawer::with_options(DrawerOptions {
            analyze_script: true,
            ..Default::default()
        });

        if is_setup {
            analyzer.analyze_script_setup(&script_content);
        } else {
            analyzer.analyze_script_plain(&script_content);
        }

        let croquis = analyzer.finish();
        let mut facts = vize_semantic::facts::CroquisFacts::new(&croquis);
        // `ScriptCompletion` declares the Bindings demand, so the lookup only
        // fails if that declaration drifts; keep the generic items then.
        let Ok(bindings) = facts
            .prepare::<ScriptCompletion>()
            .get::<vize_semantic::facts::Bindings>()
        else {
            return items_vec;
        };

        // Scope-aware completion: include nested bindings (closures, blocks,
        // v-for params, etc.) that are visible at the cursor. We avoid
        // duplicating top-level bindings that the loop below already adds.
        let local_offset = ctx.offset.saturating_sub(script_offset) as u32;
        if local_offset <= script_content.len() as u32 {
            for (name, binding, scope_kind) in croquis.scopes.bindings_visible_at(local_offset) {
                if bindings.contains_binding(name) {
                    continue;
                }
                if !is_nested_user_scope(scope_kind) {
                    // Module / global scopes are surfaced via the existing
                    // composition_api and import completion blocks; skip them
                    // here to avoid duplicating well-known names.
                    continue;
                }
                items_vec.push(inner_scope_completion_item(
                    name,
                    binding.binding_type,
                    scope_kind,
                ));
            }
        }

        // Add bindings with type information
        for (name, binding_type) in bindings.typed() {
            let (kind, mut type_detail, mut doc) =
                items::binding_type_to_completion_info(binding_type);
            let reactive_source = vize_semantic::facts::reactivity_lookup(&croquis, name);
            if let Some(ref source) = reactive_source
                && let Some((reactive_detail, reactive_doc)) =
                    reactive_completion_info(&script_content, name, source.kind)
            {
                type_detail = reactive_detail;
                doc = reactive_doc;
            }

            // For refs in script, add .value hint
            let needs_value = reactive_source
                .map(|source| source.kind.needs_value_access())
                .unwrap_or_else(|| {
                    matches!(
                        binding_type,
                        BindingType::SetupRef | BindingType::SetupMaybeRef
                    )
                });

            items_vec.push(CompletionItem {
                label: name.to_string(),
                kind: Some(kind),
                label_details: Some(CompletionItemLabelDetails {
                    detail: Some(type_detail.clone()),
                    description: if needs_value {
                        Some(".value".to_string())
                    } else {
                        None
                    },
                }),
                detail: Some(type_detail),
                documentation: Some(Documentation::MarkupContent(MarkupContent {
                    kind: MarkupKind::Markdown,
                    value: doc,
                })),
                sort_text: Some(format!("0{}", name)),
                ..Default::default()
            });
        }

        // Add reactive sources. Reactive bindings (ref/computed/...) are
        // already emitted by the bindings loop above with their reactive type
        // detail, so skip any source whose name is a known binding to avoid
        // listing the same identifier twice.
        for source in vize_semantic::facts::reactivity_sources(&croquis) {
            if bindings.contains_binding(source.name.as_str()) {
                continue;
            }
            let needs_value = source.kind.needs_value_access();
            let (type_detail, doc) =
                reactive_completion_info(&script_content, source.name.as_str(), source.kind)
                    .unwrap_or_else(|| {
                        let kind_str = source.kind.to_display().to_string();
                        let doc = if needs_value {
                            "Needs `.value` access in script.".to_string()
                        } else {
                            "Direct access (no `.value` needed).".to_string()
                        };
                        (kind_str, doc)
                    });

            items_vec.push(CompletionItem {
                label: source.name.to_string(),
                kind: Some(CompletionItemKind::VARIABLE),
                label_details: Some(CompletionItemLabelDetails {
                    detail: Some(type_detail.clone()),
                    description: if needs_value {
                        Some(".value".to_string())
                    } else {
                        None
                    },
                }),
                detail: Some(type_detail),
                documentation: Some(Documentation::MarkupContent(MarkupContent {
                    kind: MarkupKind::Markdown,
                    value: doc,
                })),
                sort_text: Some(format!("0{}", source.name)),
                ..Default::default()
            });
        }
    }

    items_vec
}

fn inner_scope_completion_item(
    name: &str,
    binding_type: BindingType,
    scope_kind: ScopeKind,
) -> CompletionItem {
    let (kind, type_detail, doc) = items::binding_type_to_completion_info(binding_type);
    let scope_label = scope_kind_short_label(scope_kind);
    let description = format!("local · {scope_label}");
    CompletionItem {
        label: name.to_string(),
        kind: Some(kind),
        label_details: Some(CompletionItemLabelDetails {
            detail: Some(type_detail.clone()),
            description: Some(description.clone()),
        }),
        detail: Some(format!("{type_detail} (in {scope_label})")),
        documentation: Some(Documentation::MarkupContent(MarkupContent {
            kind: MarkupKind::Markdown,
            value: format!(
                "**Local binding** in `{scope_label}` scope.\n\n```typescript\n{name}: {type_detail}\n```\n\n{doc}",
            ),
        })),
        // `00` is lexicographically smaller than the `0` prefix used for
        // top-level setup bindings, so closer-scope candidates rank higher in
        // the editor's completion list.
        sort_text: Some(format!("00{name}")),
        ..Default::default()
    }
}
