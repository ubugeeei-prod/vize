//! Visibility of template-scope bindings at a template-relative offset.

use vize_semantic::{Croquis, Scope, ScopeData, ScopeId, ScopeKind};

/// Whether `name` is already bound where a template expression uses it.
///
/// `summary.bindings` answers for every script and setup binding and carries no
/// offset, so the offset-sensitive part of this question is only ever about the
/// scopes the *template* introduces: `v-for` aliases, `v-slot` props and the
/// `$event` an event handler binds.
///
/// `Croquis::bindings_visible_at` cannot answer it on its own. It starts from
/// `scope_at_offset`, which picks the smallest-span scope containing the offset
/// out of one flat table that mixes script scopes — whose spans are measured
/// over the script text — with template scopes, whose spans are measured over
/// the template text. The two ranges overlap for every template offset below
/// the script's length, the script scope usually wins on span size because it
/// stops at the end of the script, and `bindings_visible_at` then walks that
/// scope's parents, which never include the enclosing `v-for`.
///
/// A `<script setup>` of 140 characters and a `v-for` spanning template offsets
/// 13..209 is the measured case (#4423, elk `CommonRouteTabs.vue`): the alias
/// read at template offset 103 resolved against the script scope and reported
/// `TS2339`, while the same alias read at offset 148 — past the script's length
/// — resolved correctly. Inserting one HTML comment ahead of the element moved
/// every offset past 140 and the diagnostics disappeared, which is the shape of
/// the collision rather than of a real undeclared name.
///
/// So ask the template scopes directly. They nest properly among themselves, so
/// every one whose span contains the offset encloses that offset and there is
/// no smallest-span tie-break to get wrong. This only ever *adds* a reason for a
/// name to count as bound, so it cannot introduce a diagnostic the previous rule
/// did not already produce.
pub(super) fn is_visible_template_binding(
    summary: &Croquis,
    name: &str,
    template_offset: u32,
) -> bool {
    super::super::super::script_facts::contains_binding(summary, name)
        || crate::virtual_ts::props::is_template_model_prop(summary, name)
        || binds_in_enclosing_template_scope(summary, name, template_offset)
}

/// Template expressions carry the lexical scope in which the drawer visited
/// them. This is more reliable than source order for same-element directives:
/// Vue's `v-for` aliases are already in scope for `:is`/`:key` even when those
/// attributes precede the authored `v-for` token. `v-if` is visited before the
/// loop and therefore retains its parent scope.
pub(super) fn is_visible_template_binding_in_scope(
    summary: &Croquis,
    name: &str,
    scope_id: ScopeId,
) -> bool {
    if super::super::super::script_facts::contains_binding(summary, name)
        || crate::virtual_ts::props::is_template_model_prop(summary, name)
    {
        return true;
    }
    let mut current = Some(scope_id);
    while let Some(id) = current {
        let Some(scope) = summary.scopes.get_scope(id) else {
            return false;
        };
        if is_template_introduced_scope(scope.kind) && scope.get_binding(name).is_some() {
            return true;
        }
        current = scope.parent();
    }
    false
}

pub(super) fn is_inside_template_scope(summary: &Croquis, template_offset: u32) -> bool {
    summary
        .scopes
        .iter()
        .any(|scope| is_active_template_scope(scope, template_offset))
}

fn binds_in_enclosing_template_scope(summary: &Croquis, name: &str, template_offset: u32) -> bool {
    // An iterable is evaluated before its own aliases exist. Resolve its
    // references from the actual parent rather than the enclosing element span.
    let mut decoded_parent = None;
    for scope in summary.scopes.iter() {
        let Some(span) = summary.scopes.v_for_source_span(scope.id) else {
            continue;
        };
        if span.contains(&template_offset) {
            return scope
                .parent()
                .is_some_and(|parent| is_visible_template_binding_in_scope(summary, name, parent));
        }
        // Unrecovered facts remain in decoded coordinates. Require the
        // original spelling at that offset and prefer any authored owner.
        if template_offset >= span.end
            && scope.span.contains(template_offset)
            && let ScopeData::VFor(data) = scope.data()
            && data
                .source
                .get((template_offset - span.start) as usize..)
                .is_some_and(|rest| rest.starts_with(name))
        {
            decoded_parent = scope.parent();
        }
    }
    if let Some(parent) = decoded_parent {
        return is_visible_template_binding_in_scope(summary, name, parent);
    }
    summary.scopes.iter().any(|scope| {
        is_active_template_scope(scope, template_offset)
            && scope.bindings().any(|(binding, data)| {
                binding == name && data.declaration_offset <= template_offset
            })
    })
}

fn is_active_template_scope(scope: &Scope, template_offset: u32) -> bool {
    if !is_template_introduced_scope(scope.kind) || !scope.span.contains(template_offset) {
        return false;
    }

    let mut has_bindings = false;
    for (_, binding) in scope.bindings() {
        has_bindings = true;
        if binding.declaration_offset <= template_offset {
            return true;
        }
    }
    !has_bindings
}

/// Scope kinds a template — and only a template — introduces, so their spans are
/// always template-relative and safe to test against a template offset.
///
/// `Callback` is deliberately absent: `<script setup>` and template expressions
/// both create it, so its span may be measured over either text, and a script
/// callback whose range happens to cover a template offset would suppress a real
/// diagnostic.
fn is_template_introduced_scope(kind: ScopeKind) -> bool {
    matches!(
        kind,
        ScopeKind::VFor | ScopeKind::VSlot | ScopeKind::EventHandler
    )
}
