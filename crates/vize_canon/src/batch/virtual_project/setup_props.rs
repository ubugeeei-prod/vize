use std::path::Path;

use vize_atelier_sfc::{
    SfcDescriptor, croquis::merge_resolved_typed_props_into_croquis_with_sources,
};
use vize_carton::FxHashSet;
use vize_croquis::{BindingType, Croquis, macros::PropDefinition};

#[cfg(all(test, unix))]
mod bare_specifier_tests;
mod cache;
mod default_props;
mod imports;
mod runtime_props;
mod syntax;

pub(super) use cache::RuntimePropResolveCache;

use crate::virtual_ts::RESOLVED_RUNTIME_DEFAULT;
use default_props::merge_type_based_with_defaults_into_croquis;
use imports::find_imported_runtime_binding;
use runtime_props::{resolve_imported_runtime_props, resolve_inline_runtime_props};
use syntax::runtime_arg_identifier;

pub(super) fn augment_type_based_props_from_script_context(
    parses: Option<&vize_croquis::script_parser::ScriptParses<'_>>,
    croquis: &mut Croquis,
    descriptor: &SfcDescriptor<'_>,
    path: &Path,
    cache: &RuntimePropResolveCache,
) {
    // Only typed props and generic typed slots consume the lexical world.
    // Script-only SFCs and ordinary runtime props keep their Croquis facts.
    if croquis
        .macros
        .define_props()
        .and_then(|call| call.type_args.as_ref())
        .is_some()
        || (croquis.macros.define_slots().and_then(|call| call.type_args.as_ref()).is_some()
            && croquis.scopes.iter().any(|scope| matches!(scope.data(), vize_croquis::ScopeData::ScriptSetup(setup) if setup.generic.is_some())))
    {
        let path_string = path.to_string_lossy();
        merge_resolved_typed_props_into_croquis_with_sources(
            parses,
            croquis,
            descriptor,
            path_string.as_ref(),
            &cache.type_sources,
        );
    }
    merge_imported_runtime_props_into_croquis(croquis, descriptor, path, cache);

    let script_setup_source = descriptor
        .script_setup
        .as_ref()
        .map(|script| script.content.as_ref());
    if let Some(script_setup_source) = script_setup_source {
        merge_type_based_with_defaults_into_croquis(
            parses,
            croquis,
            script_setup_source,
            descriptor
                .script
                .as_ref()
                .map(|script| script.content.as_ref()),
            path,
            cache,
        );
    }
}

fn merge_imported_runtime_props_into_croquis(
    croquis: &mut Croquis,
    descriptor: &SfcDescriptor<'_>,
    path: &Path,
    cache: &RuntimePropResolveCache,
) {
    let Some(script_setup) = descriptor.script_setup.as_ref() else {
        return;
    };
    let Some(runtime_arg) = croquis
        .macros
        .define_props()
        .filter(|call| call.type_args.is_none())
        .and_then(|call| call.runtime_args.as_deref())
    else {
        return;
    };

    let mut visited = FxHashSet::default();
    let props = if let Some(runtime_binding) = runtime_arg_identifier(runtime_arg) {
        let import =
            find_imported_runtime_binding(&script_setup.content, runtime_binding).or_else(|| {
                descriptor.script.as_ref().and_then(|script| {
                    find_imported_runtime_binding(&script.content, runtime_binding)
                })
            });
        let Some(import) = import else {
            return;
        };
        resolve_imported_runtime_props(
            path,
            import.source.as_str(),
            import.imported.as_str(),
            runtime_binding,
            &mut visited,
            cache,
        )
    } else {
        resolve_inline_runtime_props(&script_setup.content, path, &mut visited, cache)
    };
    if props.is_empty() {
        return;
    }

    merge_resolved_runtime_props_into_croquis(croquis, props);
}

fn merge_resolved_runtime_props_into_croquis(croquis: &mut Croquis, props: Vec<PropDefinition>) {
    croquis.macros.set_resolved_prop_defaults(
        props
            .iter()
            .filter(|prop| prop.default_value.is_some())
            .map(|prop| prop.name.clone())
            .collect(),
    );

    let mut known: FxHashSet<_> = croquis
        .macros
        .props()
        .iter()
        .map(|prop| prop.name.clone())
        .collect();
    for mut prop in props {
        if known.contains(&prop.name) {
            if let Some(prop_type) = prop.prop_type.as_deref() {
                croquis
                    .macros
                    .refine_unknown_prop_type(prop.name.as_str(), prop_type);
            }
            continue;
        }
        known.insert(prop.name.clone());
        if !croquis.has_binding(prop.name.as_str()) {
            croquis.note_binding(prop.name.as_str(), BindingType::Props);
        }
        if prop.default_value.as_deref() == Some(RESOLVED_RUNTIME_DEFAULT) {
            prop.default_value = None;
        }
        croquis.macros.add_prop(prop);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn augment(source: &str) -> Croquis {
        let descriptor =
            vize_atelier_sfc::parse_sfc(source, vize_atelier_sfc::SfcParseOptions::default())
                .unwrap();
        let mut croquis = vize_atelier_sfc::croquis::analyze_sfc_descriptor(
            &descriptor,
            None,
            vize_atelier_sfc::croquis::SfcCroquisOptions::full(),
        );
        augment_type_based_props_from_script_context(
            None,
            &mut croquis,
            &descriptor,
            Path::new("/project/src/Component.vue"),
            &RuntimePropResolveCache::default(),
        );
        croquis
    }

    #[test]
    fn batch_builds_the_type_world_only_for_typed_props() {
        for source in [
            "<script setup lang=\"ts\">const count = 1;</script>",
            "<script setup lang=\"ts\">defineProps({ label: String });</script>",
        ] {
            assert!(augment(source).types.resolved_world().is_none(), "{source}");
        }

        let typed = augment("<script setup lang=\"ts\">defineProps<{ label: string }>();</script>");
        assert!(typed.types.resolved_world().is_some());
        assert!(typed.macros.props().iter().any(|prop| prop.name == "label"));
    }

    #[test]
    fn batch_reads_no_import_for_props_spelled_in_the_component() {
        let typed = augment(
            "<script setup lang=\"ts\">import type { State } from './store';\n\
             import { inject } from 'vue';\n\
             const state = inject<State>('state');\n\
             defineProps<{ label: string; state?: State | null }>();</script>",
        );
        let world = typed.types.resolved_world().unwrap();
        assert_eq!(world.modules.len(), 1);
        assert_eq!(typed.types.resolved_props_complete(), Some(true));
        let props: Vec<_> = typed
            .macros
            .props()
            .iter()
            .map(|prop| (prop.name.as_str(), prop.required))
            .collect();
        assert_eq!(props, [("label", true), ("state", false)]);
    }

    #[test]
    fn generic_slot_contracts_without_typed_props_have_a_root_world() {
        let typed = augment(
            "<script setup lang=\"ts\" generic=\"T extends object\">\
             defineSlots<{ [K in `${keyof T & string}-cell`]: (p: { row: T }) => unknown }>();</script>",
        );
        let world = typed
            .types
            .resolved_world()
            .expect("typed generic slots need lexical types");
        assert_eq!(world.modules.len(), 1);
        let resolved = world.resolve_slot_signatures(
            "{ [K in `${keyof T & string}-cell`]: (p: { row: T }) => unknown }",
            "T extends object",
        );
        assert!(resolved.complete);
        let unsupported = augment(
            "<script setup lang=\"ts\" generic=\"T\">import type { Unused } from './unused';\
             defineSlots<T extends string ? {} : never>();</script>",
        );
        assert_eq!(unsupported.types.resolved_world().unwrap().modules.len(), 1);
    }

    #[test]
    fn resolved_runtime_defaults_keep_presence_separate_from_authored_metadata() {
        let mut croquis = Croquis::default();
        merge_resolved_runtime_props_into_croquis(
            &mut croquis,
            vec![
                PropDefinition {
                    name: "resolved".into(),
                    prop_type: Some("string".into()),
                    required: false,
                    default_value: Some(RESOLVED_RUNTIME_DEFAULT.into()),
                },
                PropDefinition {
                    name: "authored".into(),
                    prop_type: Some("number".into()),
                    required: true,
                    default_value: Some("42".into()),
                },
            ],
        );

        let mut resolved = croquis.macros.resolved_prop_defaults().collect::<Vec<_>>();
        resolved.sort_unstable();
        assert_eq!(resolved, ["authored", "resolved"]);
        assert_eq!(
            croquis
                .macros
                .props()
                .iter()
                .map(|prop| (
                    prop.name.as_str(),
                    prop.prop_type.as_deref(),
                    prop.required,
                    prop.default_value.as_deref(),
                ))
                .collect::<Vec<_>>(),
            [
                ("resolved", Some("string"), false, None),
                ("authored", Some("number"), true, Some("42")),
            ]
        );
    }
}
