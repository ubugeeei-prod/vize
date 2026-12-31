//! a11y/landmark-roles
//!
//! Validate landmark role placement and uniqueness.
//! Based on markuplint's `landmark-roles` rule.
//!
//! Checks:
//! - Duplicate `<main>` landmarks (only one allowed)
//! - Nested interactive landmarks of the same type
//! - Multiple `<nav>` elements without distinct labels
//!
//! ## Examples
//!
//! ### Invalid
//! ```vue
//! <template>
//!   <main>content</main>
//!   <main>another main</main>
//! </template>
//! ```
//!
//! ### Valid
//! ```vue
//! <template>
//!   <main>content</main>
//!   <nav aria-label="Primary">primary nav</nav>
//!   <nav aria-label="Footer">footer nav</nav>
//! </template>
//! ```

use crate::a11y::AriaRole;
use std::cell::RefCell;
use vize_ast::RootNode;
use vize_linter_rule::a11y_helpers::string_literal_value;
use vize_linter_rule::a11y_markup::{
    get_static_or_bound_literal_markup_value, is_vue_is_component,
};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::{LintDiagnostic, Severity};
use vize_linter_rule::ir::TemplateSyntax;
use vize_linter_rule::markup::{
    MarkupBindingKind, MarkupBranch, MarkupContext, MarkupDocument, MarkupElement,
    MarkupElementKind, MarkupRule, MarkupTraversal,
};
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};
use vize_shared_lib::FxHashMap;
use vize_shared_lib::FxHashSet;
use vize_shared_lib::String;
use vize_shared_lib::ToCompactString;

static META: RuleMeta = RuleMeta {
    name: "a11y/landmark-roles",
    description: "Validate landmark role placement and uniqueness",
    category: RuleCategory::Accessibility,
    fixable: false,
    default_severity: Severity::Warning,
};

#[derive(Default)]
/// Implements the `opinionated/a11y/landmark-roles` lint rule.
pub struct LandmarkRoles;

struct LandmarkInfo {
    role: String,
    label: Option<LandmarkLabel>,
    start: u32,
    end: u32,
    branches: Vec<MarkupBranch>,
}

enum LandmarkLabel {
    Static(String),
    Dynamic,
}

/// Landmark roles an explicit `role` attribute can declare.
const EXPLICIT_LANDMARK_ROLES: [&str; 8] = [
    "banner",
    "complementary",
    "contentinfo",
    "form",
    "main",
    "navigation",
    "region",
    "search",
];

/// The landmark role of an element: its first valued static `role`, else the
/// tag's implicit role.
fn get_landmark_role(element: &MarkupElement<'_>) -> Option<&'static str> {
    let mut explicit = None;
    element.walk_bindings(&mut |binding| {
        if explicit.is_none()
            && binding.kind() == MarkupBindingKind::Attribute
            && binding.is_unqualified_arg_exact("role")
        {
            explicit = binding.static_value();
        }
    });
    if let Some(value) = explicit {
        return EXPLICIT_LANDMARK_ROLES
            .into_iter()
            .find(|role| *role == value);
    }

    // Implicit roles from tags
    match element.tag() {
        "main" => Some("main"),
        "nav" => Some("navigation"),
        "aside" => Some("complementary"),
        "header" => Some("banner"),
        "footer" => Some("contentinfo"),
        "form" => Some("form"),
        "section" if get_label(element).is_some() => Some("region"),
        "search" => Some("search"),
        _ => None,
    }
}

/// Whether a `<header>` or `<footer>` inside `element` is no page landmark.
fn scopes_header_and_footer(element: &MarkupElement<'_>) -> bool {
    // A component, `<template>` or `<slot>` renders no element of its own.
    element.kind() == MarkupElementKind::Element
        && !is_vue_is_component(element)
        && (matches!(
            element.tag(),
            "article" | "aside" | "main" | "nav" | "section"
        ) || matches!(
            applied_role(element),
            Some("article" | "complementary" | "main" | "navigation" | "region")
        ))
}

/// The first role of the `role` list that ARIA defines.
fn applied_role<'a>(element: &MarkupElement<'a>) -> Option<&'a str> {
    literal_role(element)?
        .split_ascii_whitespace()
        .find(|role| AriaRole::is_valid_role(role))
}

/// The text of the first literal `role`. `:[role]` does not count, since the
/// attribute it sets is only known at runtime.
fn literal_role<'a>(element: &MarkupElement<'a>) -> Option<&'a str> {
    let mut role = None;
    element.walk_bindings(&mut |binding| {
        if role.is_none() && binding.is_static_unqualified_arg_exact("role") {
            role = match binding.kind() {
                MarkupBindingKind::Attribute => binding.static_value(),
                MarkupBindingKind::Bind => binding.expression().and_then(string_literal_value),
                _ => None,
            };
        }
    });
    role
}

/// Whether the `role` of `element` is a landmark, or is only known at runtime.
fn can_declare_landmark(element: &MarkupElement<'_>) -> bool {
    match applied_role(element) {
        Some(role) => EXPLICIT_LANDMARK_ROLES.contains(&role),
        None => has_bound_attribute(element, "role") && literal_role(element).is_none(),
    }
}

/// Whether `element` can render its children outside of its own place.
///
/// A component can teleport its slots. Vue's other built-in components and a
/// disabled `<Teleport>` keep them in place.
fn can_move_children(element: &MarkupElement<'_>) -> bool {
    match element.tag() {
        "Teleport" | "teleport" => !is_disabled(element),
        "Transition" | "transition" | "TransitionGroup" | "transition-group" | "KeepAlive"
        | "keep-alive" | "Suspense" | "suspense" => false,
        _ => element.is_component() || is_vue_is_component(element),
    }
}

fn is_disabled(element: &MarkupElement<'_>) -> bool {
    let mut disabled = false;
    element.walk_bindings(&mut |binding| {
        disabled |= binding.is_static_unqualified_arg_exact("disabled")
            && match binding.kind() {
                MarkupBindingKind::Attribute => true,
                MarkupBindingKind::Bind => binding.expression().is_some_and(|value| {
                    // Vue reads an empty string as `true` for a Boolean prop.
                    value.trim() == "true" || string_literal_value(value) == Some("")
                }),
                _ => false,
            };
    });
    disabled
}

/// Start offsets of each `<header>` and `<footer>` without a landmark role.
///
/// HTML-AAM maps them to `banner` and `contentinfo` only outside of
/// sectioning content and `<main>`.
fn scoped_headers_and_footers(document: &MarkupDocument<'_>) -> FxHashSet<u32> {
    // Whether the children of each open element are inside such content.
    let open = RefCell::new(Vec::new());
    let mut scoped = FxHashSet::default();
    document.walk_tree(
        &mut |element| {
            let mut open = open.borrow_mut();
            let inside = open.last().copied().unwrap_or(false);
            if inside
                && matches!(element.tag(), "header" | "footer")
                && !can_declare_landmark(&element)
            {
                scoped.insert(element.range().start);
            }
            open.push(
                !can_move_children(&element) && (inside || scopes_header_and_footer(&element)),
            );
        },
        &mut |_| {
            open.borrow_mut().pop();
        },
    );
    scoped
}

fn has_bound_attribute(element: &MarkupElement<'_>, name: &str) -> bool {
    let mut found = false;
    element.walk_bindings(&mut |binding| {
        found |=
            binding.kind() == MarkupBindingKind::Bind && binding.is_unqualified_arg_exact(name);
    });
    found
}

fn get_label(element: &MarkupElement<'_>) -> Option<LandmarkLabel> {
    for name in ["aria-label", "aria-labelledby", "title"] {
        if let Some(value) = get_static_or_bound_literal_markup_value(element, name)
            && !value.trim().is_empty()
        {
            return Some(LandmarkLabel::Static(value.to_compact_string()));
        }

        if has_bound_attribute(element, name) {
            return Some(LandmarkLabel::Dynamic);
        }
    }

    None
}

fn collect_landmarks(document: &MarkupDocument<'_>) -> Vec<LandmarkInfo> {
    let scoped = scoped_headers_and_footers(document);
    let mut landmarks = Vec::new();
    document.walk_branched_elements(&mut |element, branches| {
        if !element.is_component()
            && !scoped.contains(&element.range().start)
            && let Some(role) = get_landmark_role(&element)
        {
            let range = element.range();
            landmarks.push(LandmarkInfo {
                role: role.to_compact_string(),
                label: get_label(&element),
                start: range.start,
                end: range.end,
                branches: branches.to_vec(),
            });
        }
    });
    landmarks
}

fn can_coexist(left: &LandmarkInfo, right: &LandmarkInfo) -> bool {
    MarkupBranch::can_coexist(&left.branches, &right.branches)
}

impl LandmarkRoles {
    fn check_document(ctx: &mut LintContext<'_>, document: &MarkupDocument<'_>) {
        let landmarks = collect_landmarks(document);

        // Check 1: Duplicate main landmarks
        let mains: Vec<&LandmarkInfo> = landmarks.iter().filter(|l| l.role == "main").collect();
        if mains.len() > 1 {
            for (index, main) in mains.iter().enumerate().skip(1) {
                if !mains
                    .iter()
                    .take(index)
                    .any(|prior| can_coexist(prior, main))
                {
                    continue;
                }
                let message = ctx.t("a11y/landmark-roles.duplicate_main");
                let diag = LintDiagnostic::warn(META.name, message, main.start, main.end)
                    .with_help(
                        ctx.t("a11y/landmark-roles.help_duplicate_main")
                            .into_owned(),
                    );
                ctx.report(diag);
            }
        }

        // Check 2: Multiple nav/aside/etc. without labels
        let mut role_groups: FxHashMap<&str, Vec<&LandmarkInfo>> = FxHashMap::default();
        for landmark in &landmarks {
            role_groups
                .entry(landmark.role.as_str())
                .or_default()
                .push(landmark);
        }

        for (role, group) in &role_groups {
            if *role == "main" {
                continue; // Already handled
            }
            if group.len() > 1 {
                let unlabeled: Vec<&&LandmarkInfo> = group
                    .iter()
                    .filter(|landmark| {
                        landmark.label.is_none()
                            && group.iter().any(|other| {
                                other.start != landmark.start && can_coexist(other, landmark)
                            })
                    })
                    .collect();
                for landmark in unlabeled {
                    let message =
                        ctx.t_fmt("a11y/landmark-roles.missing_label", &[("role", *role)]);
                    let diag =
                        LintDiagnostic::warn(META.name, message, landmark.start, landmark.end)
                            .with_help(
                                ctx.t("a11y/landmark-roles.help_missing_label").into_owned(),
                            );
                    ctx.report(diag);
                }

                let mut static_labels: FxHashMap<&str, Vec<&LandmarkInfo>> = FxHashMap::default();
                for landmark in group {
                    if let Some(LandmarkLabel::Static(label)) = &landmark.label {
                        static_labels
                            .entry(label.as_str())
                            .or_default()
                            .push(landmark);
                    }
                }

                for duplicate_group in static_labels.values().filter(|labels| labels.len() > 1) {
                    for landmark in duplicate_group {
                        if !duplicate_group.iter().any(|other| {
                            other.start != landmark.start && can_coexist(other, landmark)
                        }) {
                            continue;
                        }
                        let message =
                            ctx.t_fmt("a11y/landmark-roles.missing_label", &[("role", *role)]);
                        let diag =
                            LintDiagnostic::warn(META.name, message, landmark.start, landmark.end)
                                .with_help(
                                    ctx.t("a11y/landmark-roles.help_missing_label").into_owned(),
                                );
                        ctx.report(diag);
                    }
                }
            }
        }
    }
}

impl MarkupRule for LandmarkRoles {
    fn name(&self) -> &'static str {
        META.name
    }

    fn traversal(&self) -> MarkupTraversal {
        MarkupTraversal::Document
    }

    fn enter_document(&self, ctx: &mut MarkupContext<'_, '_>, document: &MarkupDocument) {
        Self::check_document(ctx.lint(), document);
    }
}

impl Rule for LandmarkRoles {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }

    fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
        vize_linter_rule::rule::RuleHooks::TEMPLATE
    }

    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        Some(self)
    }

    fn jsx_needs_lowering(&self) -> bool {
        // Landmarks are compared within each render root, across the branches
        // its conditionals choose between.
        true
    }

    fn run_on_template<'a>(&self, ctx: &mut LintContext<'a>, root: &RootNode<'a>) {
        Self::check_document(ctx, &MarkupDocument::new(root, TemplateSyntax::Vue));
    }
}

#[cfg(test)]
mod tests;
