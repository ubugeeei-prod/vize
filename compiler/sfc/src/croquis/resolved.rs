use crate::script::{ScriptCompileContext, TypeSourceSnapshot};
use crate::types::SfcDescriptor;
use vize_carton::FxHashSet;
use vize_semantic::Croquis;
use vize_semantic::script_parser::ScriptParses;

/// Merge props resolved by the script compile context — which performs
/// cross-file and node_modules type resolution — into a Croquis summary.
///
/// Croquis alone cannot resolve props inherited through imported or heritage
/// types (`interface Props extends Omit<ImportedProps, ...>`), so
/// template-binding checks and virtual TS generation would treat those props
/// as undefined references. This mirrors the merge the compiler performs in
/// `compile.rs`.
pub fn merge_resolved_props_into_croquis(
    croquis: &mut Croquis,
    descriptor: &SfcDescriptor<'_>,
    filename: &str,
) {
    merge_resolved(None, croquis, descriptor, filename, None);
}

/// [`merge_resolved_props_into_croquis`] against `sources`, reading the
/// root script through the projection's shared parses when given.
pub fn merge_resolved_props_into_croquis_with_sources(
    parses: Option<&ScriptParses<'_>>,
    croquis: &mut Croquis,
    descriptor: &SfcDescriptor<'_>,
    filename: &str,
    sources: &TypeSourceSnapshot,
) {
    merge_resolved(parses, croquis, descriptor, filename, Some(sources));
}

/// [`merge_resolved_props_into_croquis_with_sources`] for a caller that reads
/// the world to expand typed `defineProps<T>()` and generic keyed slots.
///
/// Property resolution is structural: it never follows the type of a member.
/// A props type spelled in the SFC itself (an inline literal, or the SFC's
/// own aliases and interfaces) therefore resolves from the root script alone,
/// whatever its members import. Generic typed slots additionally request a
/// dependency only when their conservative lexical expansion encounters a
/// missing imported module. Unsupported local slot syntax settles at the root.
///
/// The world left on `croquis` may therefore lack every imported module. Do
/// not hand that `croquis` to a reader that resolves member types across
/// modules; use [`merge_resolved_props_into_croquis_with_sources`] for those.
pub fn merge_resolved_typed_props_into_croquis_with_sources(
    parses: Option<&ScriptParses<'_>>,
    croquis: &mut Croquis,
    descriptor: &SfcDescriptor<'_>,
    filename: &str,
    sources: &TypeSourceSnapshot,
) {
    let type_args = define_props_type_args(croquis).filter(|_| descriptor.script_setup.is_some());
    let generic_slots = generic_slot_contract(croquis);
    let mut resolved = None;
    let world = descriptor_world_with(descriptor, |mut context, normal_script, is_tsx| {
        // This lightweight context is not analyzed; Croquis already owns the
        // macro information needed to retain generic slot import identities.
        context.has_define_slots_call = generic_slots.is_some();
        context.resolve_type_world_beyond_root(
            parses,
            filename,
            normal_script,
            is_tsx,
            sources,
            |root| {
                // Without a props type to expand there is nothing the root settles.
                resolved = type_args
                    .as_deref()
                    .map(|type_args| root.resolve_properties(type_args))
                    .filter(|resolved| resolved.complete);
                let slots_need_modules =
                    generic_slots.as_ref().is_some_and(|(expression, generic)| {
                        root.resolve_slot_signatures(expression, generic)
                            .needs_modules
                    });
                (type_args.is_none() || resolved.is_some()) && !slots_need_modules
            },
        )
    });
    let Some(world) = world else {
        return;
    };
    let resolved = resolved.or_else(|| {
        type_args
            .as_deref()
            .map(|type_args| world.resolve_properties(type_args))
    });
    croquis.types.set_resolved_world(world);
    if let Some(resolved) = resolved {
        add_resolved_props(croquis, resolved);
    }
}

/// The scoped type world of a descriptor's scripts, read from disk, without
/// building a Croquis summary.
pub fn resolve_descriptor_type_world(
    descriptor: &SfcDescriptor<'_>,
    filename: &str,
) -> Option<vize_semantic::types::ResolvedTypeWorld> {
    descriptor_world(None, descriptor, filename, &TypeSourceSnapshot::default())
}

/// [`resolve_descriptor_type_world`] against a disk view shared across calls.
pub fn resolve_descriptor_type_world_with_sources(
    descriptor: &SfcDescriptor<'_>,
    filename: &str,
    sources: &TypeSourceSnapshot,
) -> Option<vize_semantic::types::ResolvedTypeWorld> {
    descriptor_world(None, descriptor, filename, sources)
}

fn descriptor_world(
    parses: Option<&ScriptParses<'_>>,
    descriptor: &SfcDescriptor<'_>,
    filename: &str,
    sources: &TypeSourceSnapshot,
) -> Option<vize_semantic::types::ResolvedTypeWorld> {
    descriptor_world_with(descriptor, |context, normal_script, is_tsx| {
        context.resolve_type_world_with_parses(parses, filename, normal_script, is_tsx, sources)
    })
}

// The scoped world reads the current setup/normal text directly. The
// compatibility collector and context analysis do not contribute to it.
fn descriptor_world_with(
    descriptor: &SfcDescriptor<'_>,
    resolve: impl FnOnce(
        ScriptCompileContext,
        Option<&str>,
        bool,
    ) -> vize_semantic::types::ResolvedTypeWorld,
) -> Option<vize_semantic::types::ResolvedTypeWorld> {
    let tsx = |block: Option<&crate::types::SfcScriptBlock<'_>>| {
        block.is_some_and(|block| block.lang.as_deref() == Some("tsx"))
    };
    let Some(script_setup) = descriptor.script_setup.as_ref() else {
        let script = descriptor.script.as_ref()?;
        return Some(resolve(
            ScriptCompileContext::new(&script.content),
            None,
            tsx(Some(script)),
        ));
    };
    Some(resolve(
        ScriptCompileContext::new(&script_setup.content),
        descriptor
            .script
            .as_ref()
            .map(|script| script.content.as_ref()),
        tsx(Some(script_setup)) || tsx(descriptor.script.as_ref()),
    ))
}

fn define_props_type_args(croquis: &Croquis) -> Option<vize_carton::CompactString> {
    let type_args = croquis
        .macros
        .define_props()
        .and_then(|call| call.type_args.as_deref())?;
    Some(vize_carton::CompactString::new(
        type_args
            .strip_prefix('<')
            .and_then(|value| value.strip_suffix('>'))
            .unwrap_or(type_args),
    ))
}

fn generic_slot_contract(
    croquis: &Croquis,
) -> Option<(vize_carton::CompactString, vize_carton::CompactString)> {
    let generic = croquis.scopes.iter().find_map(|scope| match scope.data() {
        vize_semantic::ScopeData::ScriptSetup(setup) => setup.generic.clone(),
        _ => None,
    })?;
    let expression = croquis.macros.define_slots()?.type_args.as_deref()?;
    let expression = expression
        .strip_prefix('<')
        .and_then(|s| s.strip_suffix('>'))
        .unwrap_or(expression);
    Some((expression.into(), generic))
}

#[inline(never)]
pub(super) fn merge_resolved(
    parses: Option<&ScriptParses<'_>>,
    croquis: &mut Croquis,
    descriptor: &SfcDescriptor<'_>,
    filename: &str,
    sources: Option<&TypeSourceSnapshot>,
) {
    let disk_sources = TypeSourceSnapshot::default();
    let world_sources = sources.unwrap_or(&disk_sources);

    if let Some(world) = descriptor_world(parses, descriptor, filename, world_sources) {
        croquis.types.set_resolved_world(world);
    }
    if descriptor.script_setup.is_none() {
        return;
    }

    let Some(type_args) = define_props_type_args(croquis) else {
        return;
    };
    let Some(resolved) = croquis
        .types
        .resolved_world()
        .map(|world| world.resolve_properties(&type_args))
    else {
        return;
    };
    add_resolved_props(croquis, resolved);
}

fn add_resolved_props(
    croquis: &mut Croquis,
    resolved: vize_semantic::types::world::ScopedTypeProperties,
) {
    use crate::types::BindingType;
    let mut known: FxHashSet<_> = croquis
        .macros
        .props()
        .iter()
        .map(|prop| prop.name.clone())
        .collect();
    croquis.types.record_resolved_properties(&resolved);
    for prop in resolved.properties {
        if !known.insert(prop.name.clone()) {
            continue;
        }
        if !croquis.bindings.contains(prop.name.as_str()) {
            croquis.bindings.add(prop.name.as_str(), BindingType::Props);
        }
        croquis
            .macros
            .add_prop(vize_semantic::macros::PropDefinition {
                name: prop.name,
                prop_type: prop.prop_type,
                required: !prop.optional,
                default_value: None,
            });
    }
}

#[cfg(test)]
mod typed_props_tests;
