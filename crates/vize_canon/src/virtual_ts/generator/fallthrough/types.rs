//! Shared fallthrough targets with public type names for editor-facing context.

use super::{
    AttrsScan, FallthroughRootTarget, explicit_attrs_targets, possible_single_root_targets,
    push_ts_string_literal,
};
use vize_carton::{CompactString, FxHashSet, String, cstr};
use vize_croquis::Croquis;
use vize_relief::RootNode;

use crate::virtual_ts::{
    component_reference::{global_component_type_as, resolved_component_binding_reference},
    generated_names as names,
    types::{VirtualTsCheckOptions, VirtualTsOptions},
};

/// The bindings a component root resolves through. A root that is not a
/// setup binding is the `GlobalComponents` entry for its tag, and a tag
/// nothing registers keeps the open `Record<string, unknown>` surface.
pub(in crate::virtual_ts::generator) struct FallthroughComponentScope<'a> {
    pub(in crate::virtual_ts::generator) summary: &'a Croquis,
    pub(in crate::virtual_ts::generator) options: &'a VirtualTsOptions,
    pub(in crate::virtual_ts::generator) syntactic_type_only_imported_names:
        &'a FxHashSet<CompactString>,
    /// Resolve a component root to the rendered component's props when
    /// fallthrough inference is on, or when strict component attrs is on and
    /// `fallthroughAttributes` was omitted. An explicit `false` keeps the open
    /// surface, so native-root keys stay out of that diagnostic type.
    pub(in crate::virtual_ts::generator) resolve_component_roots: bool,
    /// `checkRequiredFallthroughAttributes`: forward the root's props as they
    /// are declared, minus the ones the root binds itself, instead of making
    /// every forwarded prop optional.
    pub(in crate::virtual_ts::generator) check_required: bool,
    pub(in crate::virtual_ts::generator) checks: VirtualTsCheckOptions,
}

impl<'a> FallthroughComponentScope<'a> {
    pub(in crate::virtual_ts::generator) fn new(
        summary: &'a Croquis,
        options: &'a VirtualTsOptions,
        syntactic_type_only_imported_names: &'a FxHashSet<CompactString>,
        checks: VirtualTsCheckOptions,
    ) -> Self {
        Self {
            summary,
            options,
            syntactic_type_only_imported_names,
            resolve_component_roots: checks.infers_fallthrough_attributes(),
            check_required: checks.fallthrough_attributes
                && checks.check_required_fallthrough_attributes,
            checks,
        }
    }
}

/// Template-relative starts of the component roots whose props the component
/// forwards. Empty unless fallthrough resolves to at least one component.
pub(crate) fn fallthrough_component_root_starts(
    summary: &Croquis,
    template_ast: Option<&RootNode<'_>>,
    checks: VirtualTsCheckOptions,
) -> Vec<u32> {
    let Some(template_ast) = template_ast else {
        return Vec::new();
    };
    fallthrough_targets(summary, template_ast, checks)
        .unwrap_or_default()
        .iter()
        .filter_map(|target| match target {
            FallthroughRootTarget::Component(root) => Some(root.start),
            FallthroughRootTarget::Native(_) | FallthroughRootTarget::Builtin => None,
        })
        .collect()
}

pub(super) fn fallthrough_targets(
    summary: &Croquis,
    template_ast: &RootNode<'_>,
    checks: VirtualTsCheckOptions,
) -> Option<Vec<FallthroughRootTarget>> {
    let scan = AttrsScan {
        root: template_ast,
        merge_props: checks.strict_component_attrs().then_some(summary),
    };
    if summary.template_info.inherit_attrs_disabled {
        return explicit_attrs_targets(scan);
    }
    explicit_attrs_targets(scan).or_else(|| possible_single_root_targets(template_ast))
}

impl FallthroughComponentScope<'_> {
    /// Every element the attributes may land on is native.
    pub(in crate::virtual_ts::generator) fn has_only_native_targets(
        &self,
        template_ast: Option<&RootNode<'_>>,
    ) -> bool {
        has_only_native_fallthrough_targets(self.summary, template_ast, self.checks)
    }
}

pub(super) fn has_only_native_fallthrough_targets(
    summary: &Croquis,
    template_ast: Option<&RootNode<'_>>,
    checks: VirtualTsCheckOptions,
) -> bool {
    let Some(template_ast) = template_ast else {
        return false;
    };
    fallthrough_targets(summary, template_ast, checks).is_some_and(|targets| {
        !targets.is_empty()
            && targets
                .iter()
                .all(|target| matches!(target, FallthroughRootTarget::Native(_)))
    })
}

pub(in crate::virtual_ts::generator) fn fallthrough_props_type_ref(
    scope: &FallthroughComponentScope<'_>,
    template_ast: Option<&RootNode<'_>>,
    legacy_vue2: bool,
) -> Option<String> {
    if legacy_vue2 || (scope.checks.strict_component_attrs() && !scope.resolve_component_roots) {
        return None;
    }
    fallthrough_type_ref(
        scope.summary,
        template_ast,
        scope.checks,
        false,
        Some(scope),
    )
}

/// Use public Vue types in the hook signature displayed by the editor.
pub(in crate::virtual_ts::generator) fn fallthrough_attrs_type_ref(
    summary: &Croquis,
    template_ast: Option<&RootNode<'_>>,
    checks: VirtualTsCheckOptions,
) -> Option<String> {
    fallthrough_type_ref(summary, template_ast, checks, true, None)
}

fn fallthrough_type_ref(
    summary: &Croquis,
    template_ast: Option<&RootNode<'_>>,
    checks: VirtualTsCheckOptions,
    public_types: bool,
    scope: Option<&FallthroughComponentScope<'_>>,
) -> Option<String> {
    let Some(template_ast) = template_ast else {
        return Some(open_attrs());
    };
    let targets = fallthrough_targets(summary, template_ast, checks)?;
    Some(targets_type_ref(&targets, public_types, scope))
}

fn targets_type_ref(
    targets: &[FallthroughRootTarget],
    public_types: bool,
    scope: Option<&FallthroughComponentScope<'_>>,
) -> String {
    let check_required = scope.is_some_and(|scope| scope.check_required);
    let mut ty = crate::virtual_ts::TextBuf::default();
    // Component roots read from `GlobalComponents`, by tag and inferred name.
    let mut global_roots: Vec<(&str, String)> = Vec::new();
    for (index, target) in targets.iter().enumerate() {
        let (root, surface) = match target {
            FallthroughRootTarget::Native(root) => {
                (root, native_target_surface(root.tag.as_str(), public_types))
            }
            // What Vue renders for the dynamic component or a built-in is not
            // known from the tag, exactly as for an unresolved component root.
            FallthroughRootTarget::Builtin => return open_attrs(),
            FallthroughRootTarget::Component(root) => {
                // A component root forwards what the rendered component
                // accepts: its public props and the listener props of its
                // emits, plus whatever it forwards itself.
                // The optional surface is a non-homomorphic mapped type over
                // the resolved one, so a root whose module does not resolve
                // (`typeof X` is TypeScript's error type, which every
                // conditional and homomorphic mapped type passes through as
                // `any`) degrades to an index signature instead of poisoning
                // the consumer's whole check with `any`. The required surface
                // keeps the root's own modifiers, which that mapping drops.
                let Some(resolving) = scope.filter(|scope| scope.resolve_component_roots) else {
                    return open_attrs();
                };
                // A tag no setup binding owns is the component Vue resolves
                // from the registry, which `GlobalComponents` types. The whole
                // surface is decided inside that lookup, so a tag nothing
                // registers keeps the open surface exactly as before.
                let component = match resolved_component_binding_reference(
                    resolving.summary,
                    resolving.options,
                    resolving.syntactic_type_only_imported_names,
                    root.tag.as_str(),
                ) {
                    Some(reference) => cstr!("typeof {reference}"),
                    None => {
                        let name = cstr!("__vizeRoot{}", global_roots.len());
                        global_roots.push((root.tag.as_str(), name.clone()));
                        name
                    }
                };
                let mut surface = names::helper(
                    if check_required {
                        "$ComponentFallthroughSurface"
                    } else {
                        "$ComponentFallthroughProps"
                    },
                    &[""],
                );
                surface.push('<');
                surface.push_str(component.as_str());
                surface.push('>');
                if check_required
                    && scope.is_some_and(|scope| scope.checks.check_unknown_fallthrough_props)
                {
                    // Omit over an open keyof loses the root's declared names.
                    // Remove that index before excluding the authored bindings.
                    surface = vize_carton::cstr!(
                        "{{ [K in keyof ({surface}) as string extends K ? never : K]: ({surface})[K] }}"
                    );
                }
                (root, surface)
            }
        };
        if index > 0 {
            ty.push_str(" & ");
        }
        // Forwarded props are optional to the parent unless it is asked to
        // supply the root's required ones; the root's own bindings are never
        // the parent's to provide either way.
        if !check_required {
            ty.push_str(&names::lib("Partial"));
            ty.push('<');
            ty.push_str(surface.as_str());
            ty.push('>');
        } else if root.authored_keys.is_empty() {
            ty.push_str(surface.as_str());
        } else {
            ty.push_str(&names::lib("Omit"));
            ty.push('<');
            ty.push_str(surface.as_str());
            ty.push_str(", ");
            push_omitted_keys(&mut ty, &root.authored_keys);
            ty.push('>');
        }
    }
    let mut ty = ty.into_compact();
    for (tag, name) in global_roots.iter().rev() {
        ty = global_component_type_as(tag, name, |_| ty.clone(), open_attrs().as_str());
    }
    ty
}

/// The union of string literal keys an `Omit` removes.
pub(super) fn push_omitted_keys(ty: &mut crate::virtual_ts::TextBuf, keys: &[String]) {
    for (index, key) in keys.iter().enumerate() {
        if index > 0 {
            ty.push_str(" | ");
        }
        push_ts_string_literal(ty, key.as_str());
    }
}

fn native_target_surface(tag: &str, public_types: bool) -> String {
    let mut ty = if public_types {
        String::from("import('vue').NativeElements[")
    } else {
        cstr!("{}<", names::helper("$NativeElement", &["PropertyKey"]))
    };
    push_ts_string_literal(&mut ty, tag);
    ty.push_str(if public_types { "]" } else { ">" });
    ty
}

fn open_attrs() -> String {
    cstr!("{}<string, unknown>", names::lib("Record"))
}
